import { once } from "node:events";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  AssetOrigin,
  AssetRole,
  GenerationStatus,
  JobSlot,
  OutputKind,
} from "@prisma/client";
import type { MultipartFile } from "@fastify/multipart";
import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ZipArchive } from "archiver";
import { PrismaService } from "../../common/prisma.service";
import { StorageService } from "../../common/storage/storage.service";
import { AuditService } from "../audit/audit.service";
import { ExternalStudentApiClient } from "../students/external-student-api.client";
import { createDeliveryWorkbook, type DeliveryWorkbookRow } from "./delivery-workbook";

const SOURCE_ROLES: AssetRole[] = [
  AssetRole.BLOUSE,
  AssetRole.GRADUATION,
  AssetRole.CASUAL,
  AssetRole.UNCLASSIFIED,
];

@Injectable()
export class ExportsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(StorageService) private readonly storage: StorageService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(ExternalStudentApiClient)
    private readonly studentApi: ExternalStudentApiClient,
  ) {}

  /**
   * Tải NGƯỢC ảnh đã duyệt của một đợt lên hệ thống đăng ký tốt nghiệp, theo
   * lô (offset/limit) để frontend hiện tiến trình và không nghẽn một request
   * dài. Không đổi trạng thái job nên phân trang giữ ổn định giữa các lần gọi;
   * endpoint cập nhật ảnh là idempotent nên gọi lại an toàn.
   */
  async uploadApproved(campaignId: string, offset = 0, limit = 20) {
    const where = {
      campaignId,
      status: GenerationStatus.APPROVED,
      outputs: { some: {} },
    };
    const total = await this.prisma.generationJob.count({ where });
    const jobs = await this.prisma.generationJob.findMany({
      where,
      orderBy: [{ studentId: "asc" }, { id: "asc" }],
      skip: Math.max(0, offset),
      take: Math.min(100, Math.max(1, limit)),
      select: {
        student: { select: { studentCode: true } },
        outputs: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { path: true, mimeType: true },
        },
      },
    });

    let uploaded = 0;
    const errors: Array<{ masv: string; error: string }> = [];
    const CONCURRENCY = 5;
    for (let i = 0; i < jobs.length; i += CONCURRENCY) {
      await Promise.all(
        jobs.slice(i, i + CONCURRENCY).map(async (job) => {
          const masv = job.student.studentCode;
          const out = job.outputs[0];
          if (!out) {
            errors.push({ masv, error: "Không có ảnh output." });
            return;
          }
          try {
            const buffer = await this.storage.read(out.path);
            const ext = this.extension(out.path, "jpg");
            const dataUri = `data:${out.mimeType};base64,${buffer.toString("base64")}`;
            const res = await this.studentApi.updateEditedPhoto(
              masv,
              dataUri,
              `${masv}-edited.${ext}`,
            );
            if (res.ok) uploaded += 1;
            else
              errors.push({
                masv,
                error: `HTTP ${res.status}${res.message ? `: ${res.message}` : ""}`,
              });
          } catch (reason) {
            errors.push({
              masv,
              error: reason instanceof Error ? reason.message : "Không đọc được ảnh.",
            });
          }
        }),
      );
    }

    const processed = Math.min(offset + jobs.length, total);
    await this.audit.write("operator", "export.upload_edited", "campaign", campaignId, {
      offset,
      limit,
      count: jobs.length,
      uploaded,
      failed: errors.length,
    });
    return {
      total,
      processed,
      uploaded,
      failed: errors.length,
      errors,
      done: jobs.length === 0 || processed >= total,
    };
  }

  /**
   * Creates a point-in-time rescue package. It deliberately includes every
   * student and every available image, even when generation is interrupted.
   * The database remains the source of truth for resuming; checkpoint.json is
   * a portable audit/handoff snapshot, not an import file.
   */
  async create(campaignId: string, onlySlot?: JobSlot) {
    const jobSlots = onlySlot
      ? [onlySlot]
      : [JobSlot.OUTFIT_GRADUATION];
    const packageLabel = onlySlot === JobSlot.OUTFIT_GRADUATION || !onlySlot
      ? "le-phuc"
      : "goi-cuu-ho";
    const students = await this.prisma.student.findMany({
      where: { campaignId },
      orderBy: [{ className: "asc" }, { studentCode: "asc" }],
      include: {
        assets: {
          where: { role: { in: SOURCE_ROLES } },
          orderBy: { createdAt: "asc" },
        },
        jobs: {
          // A standalone export must never accidentally select a banner result.
          where: { slot: { in: jobSlots } },
          orderBy: { updatedAt: "desc" },
          include: {
            batch: { select: { id: true, name: true, status: true } },
            outputs: { orderBy: { createdAt: "desc" } },
            reviews: { orderBy: { createdAt: "desc" }, take: 1 },
          },
        },
      },
    });
    if (!students.length)
      throw new BadRequestException(
        "Chưa có dữ liệu sinh viên để xuất gói cứu hộ.",
      );

    if (onlySlot === JobSlot.OUTFIT_GRADUATION || !onlySlot) {
      const notReady = students.filter((student) => {
        const hasSourceCutout = student.assets.some(
          (asset) => asset.origin === AssetOrigin.SYNTHESIZED && asset.sourceAssetId,
        );
        if (!student.assets.some((asset) => asset.origin === AssetOrigin.UPLOADED)) return false;
        return !hasSourceCutout && !student.jobs.some((job) =>
          job.outputs.some((output) => output.kind === OutputKind.CUTOUT),
        );
      });
      if (notReady.length) {
        const sample = notReady
          .slice(0, 8)
          .map((student) => student.studentCode)
          .join(", ");
        throw new BadRequestException(
          `Chưa thể bàn giao: ${notReady.length} sinh viên có ảnh nhưng chưa tách nền` +
            `${sample ? ` (${sample}${notReady.length > 8 ? ", …" : ""})` : ""}. ` +
            "Hãy hoàn tất hàng đợi tách nền trong Studio rồi xuất lại.",
        );
      }
    }

    const createdAt = new Date().toISOString();
    const relativePath = `${campaignId}/exports/${packageLabel}-${Date.now()}.zip`;
    const handoffDir = this.handoffMirrorDir();
    if (handoffDir) await this.resetHandoffDir(handoffDir);
    const archive = new ZipArchive({ zlib: { level: 1 } });
    const saved = this.storage.saveStream(relativePath, archive);
    const deliveryRows: DeliveryWorkbookRow[] = [];
    const packageErrors: Array<{ path: string; error: string }> = [];
    let sourcePhotos = 0;
    let generatedImages = 0;
    let approvedImages = 0;
    let failedJobs = 0;
    let resumableJobs = 0;

    for (const student of students) {
      const className = this.safeName(student.className || "Chua-xep-lop");
      const studentCode = this.safeName(student.studentCode);
      const currentJob = student.jobs[0];
      const outputJob =
        student.jobs.find(
          (job) => job.status === GenerationStatus.APPROVED && job.outputs.length,
        ) ?? student.jobs.find((job) => job.outputs.length);
      const uploadedAsset = student.assets.find((a) => a.origin === AssetOrigin.UPLOADED);
      const isOriginalUsed =
        Boolean(outputJob?.outputPath && uploadedAsset && outputJob.outputPath === uploadedAsset.path) ||
        student.assets.some((a) => a.origin === AssetOrigin.SYNTHESIZED && a.classifiedBy === "reviewer:original");
      const generatedOutput =
        isOriginalUsed
          ? (outputJob?.outputs.find((o) => o.path === outputJob.outputPath) ?? outputJob?.outputs[0])
          : (outputJob?.outputs.find((o) => o.kind === OutputKind.GENERATED) ?? outputJob?.outputs[0]);
      const cutoutOutput =
        outputJob?.outputs.find((o) => o.kind === OutputKind.CUTOUT) ?? null;
      // Gói cho PPT chỉ nhận PNG đã tách nền. Ảnh AI còn nền được giữ riêng
      // trong anh-goc-ai để đối chiếu, không được âm thầm đưa lên slide.
      const sourceCutout = student.assets.find(
        (asset) => asset.origin === AssetOrigin.SYNTHESIZED && asset.sourceAssetId,
      );
      // For students using original photo or without editing consent,
      // their Studio-produced source cutout is the handoff image.
      const exportOutput = isOriginalUsed
        ? (sourceCutout ?? cutoutOutput)
        : (cutoutOutput ?? sourceCutout);
      const sourcePaths: string[] = [];

      const originalAssets = student.assets.filter((asset) => asset.origin === AssetOrigin.UPLOADED);
      for (const [index, asset] of originalAssets.entries()) {
        const extension = this.extension(asset.path, "jpg");
        const sourceName = this.safeName(asset.fileName.replace(/\.[^.]+$/, ""));
        const sourcePath = `anh-cu/${className}/${studentCode}/${String(index + 1).padStart(2, "0")}-${asset.role.toLowerCase()}-${sourceName}.${extension}`;
        if (await this.appendStoredFile(archive, asset.path, sourcePath, packageErrors, handoffDir)) {
          sourcePaths.push(sourcePath);
          sourcePhotos += 1;
        }
      }

      let newPhotoPath = "";
      let newPhotoUrl = "";
      if (exportOutput) {
        const extension = "png";
        newPhotoPath = `anh-moi/${className}/${studentCode}.${extension}`;
        if (await this.appendStoredFile(archive, exportOutput.path, newPhotoPath, packageErrors, handoffDir)) {
          generatedImages += 1;
          newPhotoUrl = await this.storage.downloadUrl(exportOutput.path).catch(() => "");
        } else {
          newPhotoPath = "";
        }
      }
      if (generatedOutput && cutoutOutput) {
        const aiPath = `anh-goc-ai/${className}/${studentCode}.${this.extension(generatedOutput.path, "jpg")}`;
        await this.appendStoredFile(archive, generatedOutput.path, aiPath, packageErrors, handoffDir);
      }

      if (currentJob?.status === GenerationStatus.APPROVED) approvedImages += 1;
      if (currentJob?.status === GenerationStatus.FAILED) failedJobs += 1;
      if (currentJob && this.isResumable(currentJob.status)) resumableJobs += 1;

      const review = outputJob?.reviews[0] ?? currentJob?.reviews[0];
      deliveryRows.push({
        number: deliveryRows.length + 1,
        studentId: student.id,
        studentCode: student.studentCode,
        fullName: student.fullName,
        className: student.className ?? "",
        externalRecordId: student.externalRecordId ?? "",
        faculty: student.faculty ?? "",
        major: student.major ?? "",
        cohortYear: student.cohortYear,
        ceremonyYear: student.ceremonyYear,
        attending: this.yesNo(student.attending),
        registrationStatus: student.registrationStatus ?? "",
        consentConfirmedAt: student.consentConfirmedAt?.toISOString() ?? "",
        consentSource: student.consentSource ?? "",
        photoEditPreference: student.photoEditPreference ?? "",
        recordSource: student.recordSource ?? "",
        sourceDataJson: student.sourceData ? JSON.stringify(student.sourceData) : "",
        originalPhotoPaths: sourcePaths.join("\n"),
        newPhotoPath,
        newPhotoStoragePath: exportOutput?.path ?? "",
        newPhotoUrl,
        generationJobId: currentJob?.id ?? "",
        batchId: currentJob?.batchId ?? "",
        batchName: currentJob?.batch.name ?? "",
        generationStatus: currentJob?.status ?? "NOT_STARTED",
        checkpoint: this.checkpoint(currentJob),
        attempt: currentJob?.attempt ?? 0,
        provider: currentJob?.provider ?? "",
        model: currentJob?.model ?? "",
        providerTaskId: currentJob?.mediaId ?? "",
        lastError: currentJob?.error ?? "",
        jobUpdatedAt: currentJob?.updatedAt.toISOString() ?? "",
        reviewDecision: review?.decision ?? "",
        reviewer: review?.reviewer ?? "",
        reviewedAt: review?.createdAt.toISOString() ?? "",
        prompt: currentJob?.prompt ?? "",
      });
    }

    const summary = {
      schemaVersion: 1,
      campaignId,
      createdAt,
      students: students.length,
      sourcePhotos,
      generatedImages,
      approvedImages,
      failedJobs,
      resumableJobs,
      packageErrors,
      rows: deliveryRows,
    };
    const slotLabel =
      onlySlot === JobSlot.OUTFIT_GRADUATION || !onlySlot
        ? "OUTFIT_GRADUATION"
        : String(onlySlot);
    const handoffManifest = {
      schemaVersion: 1,
      exportedAt: createdAt,
      campaignId,
      slot: slotLabel,
      packageLabel,
      counts: {
        students: students.length,
        sourcePhotos,
        generatedImages,
        approvedImages,
        failedJobs,
        resumableJobs,
        packageErrors: packageErrors.length,
      },
      folders: {
        anhCu: "anh-cu/",
        anhMoi: "anh-moi/",
        anhGocAi: "anh-goc-ai/",
        workbook: "danh-sach-ban-giao.xlsx",
        checkpoint: "trang-thai/checkpoint.json",
      },
      cutoutModel: this.config.get("CUTOUT_MODEL", "isnet-general-use"),
      pptHandoffPath: "core/studio-handoff/",
    };
    const workbookBuffer = await createDeliveryWorkbook(campaignId, deliveryRows, {
      createdAt,
      sourcePhotos,
      generatedImages,
      approvedImages,
      failedJobs,
      resumableJobs,
      packageErrors: packageErrors.length,
    });
    const checkpointJson = JSON.stringify(summary, null, 2);
    const readmeText = this.readme(summary, onlySlot);
    const manifestJson = JSON.stringify(handoffManifest, null, 2);

    archive.append(workbookBuffer, { name: "danh-sach-ban-giao.xlsx" });
    archive.append(checkpointJson, { name: "trang-thai/checkpoint.json" });
    archive.append(readmeText, { name: "HUONG-DAN.txt" });
    archive.append(manifestJson, { name: "handoff.manifest.json" });
    await archive.finalize();
    const stored = await saved;

    if (handoffDir) {
      await this.mirrorHandoffFile(handoffDir, "danh-sach-ban-giao.xlsx", workbookBuffer);
      await this.mirrorHandoffFile(handoffDir, "trang-thai/checkpoint.json", Buffer.from(checkpointJson));
      await this.mirrorHandoffFile(handoffDir, "HUONG-DAN.txt", Buffer.from(readmeText));
      await this.mirrorHandoffFile(handoffDir, "handoff.manifest.json", Buffer.from(manifestJson));
    }

    await this.audit.write("operator", "export.rescue_package", "campaign", campaignId, {
      students: students.length,
      generatedImages,
      sourcePhotos,
      failedJobs,
      resumableJobs,
      packageErrors: packageErrors.length,
      size: stored.size,
      path: relativePath,
      slot: onlySlot ?? "mixed",
    });
    return {
      files: generatedImages,
      students: students.length,
      sourcePhotos,
      generatedImages,
      approvedImages,
      failedJobs,
      resumableJobs,
      packageErrors: packageErrors.length,
      size: stored.size,
      fileName: relativePath.split("/").pop(),
      url: await this.storage.downloadUrl(relativePath),
    };
  }

  /**
   * Đẩy MỘT ảnh có sẵn ở máy người dùng (ví dụ gói banner đã export lưu local)
   * lên hệ thống đăng ký. Backend làm proxy để key API không lộ ra trình duyệt.
   * masv do frontend suy từ tên file và gửi kèm.
   */
  async uploadLocalPhoto(masv: string, file: MultipartFile | undefined) {
    const code = masv?.trim();
    if (!code) throw new BadRequestException("Thiếu mã sinh viên (masv).");
    if (!file) throw new BadRequestException("Chưa chọn ảnh để tải lên.");
    if (!file.mimetype.startsWith("image/"))
      throw new BadRequestException(`File ${file.filename} không phải ảnh.`);
    const buffer = await file.toBuffer();
    const ext = this.extension(file.filename, "jpg");
    const dataUri = `data:${file.mimetype};base64,${buffer.toString("base64")}`;
    const res = await this.studentApi.updateEditedPhoto(
      code,
      dataUri,
      `${code}-edited.${ext}`,
    );
    await this.audit.write("operator", "export.upload_local", "student", code, {
      masv: code,
      fileName: file.filename,
      ok: res.ok,
      status: res.status,
    });
    return { masv: code, ok: res.ok, status: res.status, message: res.message };
  }

  private async appendStoredFile(
    archive: ZipArchive,
    storagePath: string,
    archivePath: string,
    errors: Array<{ path: string; error: string }>,
    handoffDir?: string | null,
  ) {
    try {
      const buffer = await this.storage.read(storagePath);
      const entryCompleted = once(archive, "entry");
      archive.append(buffer, { name: archivePath });
      await entryCompleted;
      if (handoffDir) await this.mirrorHandoffFile(handoffDir, archivePath, buffer);
      return true;
    } catch (reason) {
      errors.push({
        path: storagePath,
        error: reason instanceof Error ? reason.message : "Không đọc được tệp.",
      });
      return false;
    }
  }

  private handoffMirrorDir() {
    const configured = this.config.get<string>("PPT_HANDOFF_DIR", "").trim();
    if (!configured) return null;
    return resolve(configured);
  }

  private async resetHandoffDir(handoffDir: string) {
    await rm(handoffDir, { recursive: true, force: true });
    await mkdir(handoffDir, { recursive: true });
  }

  private async mirrorHandoffFile(handoffDir: string, relativePath: string, content: Buffer) {
    const target = join(handoffDir, relativePath);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }

  private checkpoint(job: {
    status: GenerationStatus;
    mediaId: string | null;
    outputs: Array<unknown>;
  } | undefined) {
    if (!job) return "NOT_STARTED";
    if (job.outputs.length) return "OUTPUT_SAVED";
    if (job.mediaId) return "RESUME_PROVIDER_TASK";
    if (job.status === GenerationStatus.CREATING)
      return "CREATE_REQUEST_UNCONFIRMED";
    if (job.status === GenerationStatus.FAILED) return "RETRY_CREATE_TASK";
    return "WAITING_TO_START";
  }

  private isResumable(status: GenerationStatus) {
    return new Set<GenerationStatus>([
      GenerationStatus.DRAFT,
      GenerationStatus.QUEUED,
      GenerationStatus.CREATING,
      GenerationStatus.PENDING,
      GenerationStatus.DOWNLOADING,
      GenerationStatus.AUTO_CHECK,
      GenerationStatus.FAILED,
    ]).has(status);
  }

  private readme(summary: {
    campaignId: string;
    createdAt: string;
    students: number;
    sourcePhotos: number;
    generatedImages: number;
    failedJobs: number;
    resumableJobs: number;
    packageErrors: Array<unknown>;
  }, onlySlot?: JobSlot) {
    return [
      "GÓI BÀN GIAO STUDIO → PPT-TOOL",
      onlySlot === JobSlot.OUTFIT_GRADUATION
        ? "Phạm vi: ảnh ghép lễ phục tốt nghiệp (không lấy banner)."
        : "Phạm vi: banner và ảnh ghép lễ phục mới nhất.",
      `Mã đợt: ${summary.campaignId}`,
      `Xuất lúc: ${summary.createdAt}`,
      `Sinh viên: ${summary.students}`,
      `Ảnh cũ: ${summary.sourcePhotos}`,
      `Ảnh mới hiện có: ${summary.generatedImages}`,
      `Job lỗi: ${summary.failedJobs}`,
      `Job có thể tiếp tục: ${summary.resumableJobs}`,
      `Tệp không đọc được khi đóng gói: ${summary.packageErrors.length}`,
      "",
      "Cấu trúc thư mục:",
      "  danh-sach-ban-giao.xlsx — danh sách đầy đủ + cột Ưu tiên chỉnh ảnh cho PPT-tool.",
      "  handoff.manifest.json — metadata bàn giao (schemaVersion, counts, cutout model).",
      "  anh-cu/ — ảnh gốc sinh viên đã nộp.",
      "  anh-moi/ — ảnh bàn giao chính, luôn là PNG đã tách nền tại Studio.",
      "  anh-goc-ai/ — ảnh AI có nền (chỉ khi đã có bản cắt nền).",
      "  trang-thai/checkpoint.json — snapshot kỹ thuật để đối chiếu.",
      "",
      "Đưa sang PPT-tool:",
      "  1. Giải nén vào PPT-tool/core/studio-handoff/ (hoặc bật PPT_HANDOFF_DIR để Studio tự sync).",
      "  2. Chạy 1_DUNG_SLIDE_LE.bat — PPT-tool ưu tiên đọc studio-handoff trước gói cũ.",
      "",
      "PPT-tool xử lý:",
      "  Có ảnh → khung vàng chung (mẫu lễ).",
      "  Mọi sinh viên có ảnh → dùng anh-moi PNG đã tách nền từ Studio.",
      "  Quyền chỉnh ảnh vẫn được giữ trong Excel để đối chiếu/audit.",
      "  Không ảnh → chỉ hiện tên + ngành.",
      "",
      "Checkpoint thật nằm trong cơ sở dữ liệu; không xóa DB hoặc thư mục uploads.",
    ].join("\r\n");
  }

  private safeName(value: string) {
    return value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9._-]/g, "-");
  }

  private extension(path: string, fallback: string) {
    const extension = path.split(".").pop()?.toLowerCase();
    return extension && /^[a-z0-9]+$/.test(extension) ? extension : fallback;
  }

  private yesNo(value: boolean | null) {
    return value === null ? "" : value ? "Có" : "Không";
  }
}
