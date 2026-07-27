import { AssetOrigin, AssetRole, JobSlot } from "@prisma/client";
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import sharp from "sharp";
import { checkImageIntegrity } from "../../common/images/image-integrity";
import { CampaignLockService } from "../../common/campaign-lock.service";
import { StorageService } from "../../common/storage/storage.service";
import { AuditService } from "../audit/audit.service";
import { OutfitClassifierFactory } from "./classifier/outfit-classifier.factory";
import { ListOutfitsDto } from "./dto/list-outfits.dto";
import { SetOutfitLabelDto } from "./dto/set-outfit-label.dto";
import { OutfitsRepository, type OutfitJobSeed } from "./outfits.repository";
import { InjectQueue } from "@nestjs/bullmq";
import type { Queue } from "bullmq";
import { StudentsService } from "../students/students.service";
import {
  DEFAULT_OUTFIT_PROMPTS,
  STANDALONE_GRADUATION_TRY_ON_PROMPT,
  REQUIRED_ROLES,
  ROLE_SLOT,
  SLOT_REFERENCE_ROLE,
  USABLE_SOURCE_ROLES,
  isBannerOnlyStudent,
  pickSourceRole,
  type OutfitSlot,
  type OutfitState,
} from "./outfit.types";

/**
 * Số ảnh gửi đi phân loại cùng lúc. Mặc định thấp vì stack inference dùng chung
 * cho nhiều dự án; tăng qua env khi biết chắc GPU đang rảnh.
 */
const DEFAULT_CLASSIFY_CONCURRENCY = 4;

type StudentWithSources = Awaited<
  ReturnType<OutfitsRepository["findStudentsWithSources"]>
>[number];

type OutfitNeed = {
  slot: OutfitSlot;
  targetRole: AssetRole;
  sourceAssetId: string;
};

type OutfitPlan = {
  state: OutfitState;
  missingRoles: AssetRole[];
  needs: OutfitNeed[];
  reason: string;
};

@Injectable()
export class OutfitsService {
  constructor(
    @Inject(OutfitsRepository) private readonly outfits: OutfitsRepository,
    @Inject(OutfitClassifierFactory)
    private readonly classifiers: OutfitClassifierFactory,
    @Inject(StorageService) private readonly storage: StorageService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(StudentsService) private readonly students: StudentsService,
    @Inject(CampaignLockService) private readonly locks: CampaignLockService,
    @InjectQueue("image-generation") private readonly queue: Queue,
  ) {}

  /**
   * Nạp thêm sinh viên MỚI từ API vào đúng đợt lễ phục này rồi tạo ảnh cho họ
   * ngay: (1) importExternal nhập các mã chưa có + tải ảnh, (2) prepareGraduation
   * tạo lô ghép lễ phục mới cho những người chưa có ảnh ghép, (3) startAll để
   * đẩy các lô OUTFIT mới vào hàng tạo. Idempotent: không có SV mới thì trả 0.
   */
  syncNewGraduationStudents(campaignId: string, actor: string) {
    return this.locks.run(
      campaignId,
      "outfits.sync-new",
      "Đang có người nạp thêm sinh viên cho đợt này. Chờ họ xong rồi thử lại.",
      () => this.syncNewGraduationStudentsLocked(campaignId, actor),
    );
  }

  private async syncNewGraduationStudentsLocked(
    campaignId: string,
    actor: string,
  ) {
    await this.ensureCampaign(campaignId);
    let imported = 0;
    try {
      const result = await this.students.importExternal(campaignId, {});
      imported = result.count ?? 0;
    } catch (error) {
      // "đều đã được nhập" / "không có sinh viên" nghĩa là không có ai mới —
      // đây là trạng thái hợp lệ, không phải lỗi.
      if (
        !(error instanceof BadRequestException) ||
        !/đã được nhập|không có sinh viên/i.test(error.message)
      )
        throw error;
    }
    const { seeds, skippedBannerOnly } =
      await this.collectGraduationSeeds(campaignId);
    // Y khoa luôn thuộc luồng banner nên có mặt trong đợt cũng không sinh job.
    const bannerNote = skippedBannerOnly
      ? ` Bỏ qua ${skippedBannerOnly.toLocaleString("vi-VN")} sinh viên Y khoa (thuộc luồng banner).`
      : "";
    if (!seeds.length)
      return {
        imported,
        newJobs: 0,
        queuedJobs: 0,
        skippedBannerOnly,
        batches: [] as Array<{ name: string; added: number; created: boolean }>,
        message: `Không có sinh viên mới cần tạo ảnh.${bannerNote}`,
      };

    const maxSize = Math.min(
      200,
      Math.max(1, Number(this.config.get("BATCH_MAX_SIZE", "200"))),
    );
    // Chèn vào lô đang có còn chỗ trước; chỉ mở lô mới cho phần dư.
    const touched = await this.outfits.appendOutfitJobs(campaignId, seeds, maxSize);
    const jobIds = touched.flatMap((batch) =>
      batch.jobIds.map((id) => ({ id, batchId: batch.id })),
    );
    // Chỉ đẩy đúng job vừa tạo vào hàng đợi — không đụng job cũ đã xong hoặc
    // đang lỗi nằm chung lô.
    const attempts = Number(this.config.get("GENERATION_MAX_RETRIES", "3"));
    await this.queue.addBulk(
      jobIds.map((job) => ({
        name: "generate-outfit",
        data: { generationId: job.id, batchId: job.batchId },
        opts: {
          jobId: `generation-${job.id}`,
          attempts,
          backoff: { type: "exponential" as const, delay: 5000 },
          priority: 5,
          removeOnComplete: 1000,
          removeOnFail: 2000,
        },
      })),
    );
    await this.outfits.markJobsQueued(jobIds.map((job) => job.id));

    const batches = touched.map((batch) => ({
      name: batch.name,
      added: batch.jobIds.length,
      created: batch.created,
    }));
    await this.audit.write(
      actor,
      "outfits.sync_new_graduation",
      "campaign",
      campaignId,
      { imported, newJobs: jobIds.length, batches, skippedBannerOnly },
    );
    return {
      imported,
      newJobs: jobIds.length,
      queuedJobs: jobIds.length,
      skippedBannerOnly,
      batches,
      message: `Đã chèn ${jobIds.length} sinh viên mới vào ${batches.map((b) => b.name).join(", ")}.${bannerNote}`,
    };
  }

  /**
   * Đưa thẳng ảnh gốc của những sinh viên chưa có ảnh ghép qua hàng duyệt, bỏ
   * qua bước tạo ảnh. Dùng khi ảnh sinh viên gửi lên đã đạt sẵn: người duyệt
   * xem và bấm duyệt như bình thường, không phải chờ AI và không tốn lượt tạo.
   *
   * Job đang chạy dở được để yên; job đang chờ thì gỡ khỏi hàng đợi trước để
   * worker không tạo đè lên ảnh gốc vừa gắn.
   */
  useOriginalForPending(campaignId: string, actor: string) {
    return this.locks.run(
      campaignId,
      "outfits.use-original",
      "Đang có người chạy 'dùng ảnh gốc' cho đợt này. Chờ xong rồi thử lại.",
      () => this.useOriginalForPendingLocked(campaignId, actor),
    );
  }

  private async useOriginalForPendingLocked(campaignId: string, actor: string) {
    await this.ensureCampaign(campaignId);
    const jobs = await this.outfits.findPendingOutfitJobsWithSource(campaignId);
    let converted = 0;
    let running = 0;
    const errors: Array<{ studentCode: string; reason: string }> = [];

    for (const job of jobs) {
      const source = job.sourceAsset;
      if (!source) continue;
      try {
        const queued = await this.queue.getJob(`generation-${job.id}`);
        // Kiểu của bullmq không liệt kê "active" nhưng trạng thái này có thật.
        const state = queued ? ((await queued.getState()) as string) : null;
        if (state === "active") {
          running += 1;
          continue;
        }
        if (queued && state !== "active") await queued.remove();

        const meta = await checkImageIntegrity(await this.storage.read(source.path));
        if (!meta.ok) {
          errors.push({
            studentCode: job.student.studentCode,
            reason: meta.reason,
          });
          continue;
        }
        await this.outfits.useOriginalAsOutput(job.id, {
          path: source.path,
          mimeType: source.mimeType,
          size: source.size,
          checksum: source.checksum,
          width: meta.width,
          height: meta.height,
        });
        converted += 1;
      } catch (error) {
        errors.push({
          studentCode: job.student.studentCode,
          reason: error instanceof Error ? error.message : "Lỗi không xác định.",
        });
      }
    }

    await this.audit.write(
      actor,
      "outfits.use_original_bulk",
      "campaign",
      campaignId,
      { candidates: jobs.length, converted, running, errors: errors.length },
    );
    return {
      candidates: jobs.length,
      converted,
      running,
      errors,
      message: converted
        ? `Đã đưa ${converted} ảnh gốc thẳng qua hàng duyệt.`
        : "Không có ảnh nào cần đưa qua hàng duyệt.",
    };
  }

  async overview(campaignId: string) {
    const campaign = await this.ensureCampaign(campaignId);
    const students = await this.outfits.findStudentsWithSources(campaignId);
    const classifier = this.classifiers.get();
    const hasTemplate = (role: AssetRole) =>
      campaign.assets.some((asset) => asset.role === role);
    const counts: Record<OutfitState, number> = {
      ready: 0,
      needs_label: 0,
      needs_synthesis: 0,
      no_photo: 0,
    };
    let plannedJobs = 0;
    let unlabelledPhotos = 0;
    let directReady = 0;
    for (const student of students) {
      const plan = this.planFor(student);
      counts[plan.state] += 1;
      plannedJobs += plan.needs.length;
      unlabelledPhotos += student.assets.filter(
        (asset) => asset.role === AssetRole.UNCLASSIFIED,
      ).length;
      if (student.assets.some((asset) => asset.origin === AssetOrigin.UPLOADED))
        directReady += 1;
    }
    return {
      classifier: { name: classifier.name, available: classifier.available },
      templates: {
        blouse: hasTemplate(AssetRole.BLOUSE_TEMPLATE),
        graduation: hasTemplate(AssetRole.GRADUATION_TEMPLATE),
      },
      total: students.length,
      unlabelledPhotos,
      plannedJobs,
      directReady,
      directNoPhoto: students.length - directReady,
      ...counts,
    };
  }

  async list(campaignId: string, query: ListOutfitsDto) {
    const students = await this.ensureStudents(campaignId);
    const search = query.search?.trim().toLocaleLowerCase("vi-VN") ?? "";
    const matching = students
      .map((student) => ({ student, plan: this.planFor(student) }))
      .filter(({ student, plan }) => {
        const matchesState = !query.state || plan.state === query.state;
        const matchesSearch =
          !search ||
          [student.studentCode, student.fullName, student.className ?? ""]
            .join(" ")
            .toLocaleLowerCase("vi-VN")
            .includes(search);
        return matchesState && matchesSearch;
      });
    const page = Math.max(1, query.page);
    const pageSize = Math.min(100, Math.max(1, query.pageSize));
    const rows = matching.slice((page - 1) * pageSize, page * pageSize);
    return {
      total: matching.length,
      page,
      pageSize,
      items: await Promise.all(
        rows.map(async ({ student, plan }) => ({
          id: student.id,
          studentCode: student.studentCode,
          fullName: student.fullName,
          className: student.className,
          state: plan.state,
          reason: plan.reason,
          missingRoles: plan.missingRoles,
          photos: await Promise.all(
            student.assets.map(async (asset) => ({
              id: asset.id,
              role: asset.role,
              origin: asset.origin,
              fileName: asset.fileName,
              classifiedBy: asset.classifiedBy,
              confidence: asset.classificationConfidence,
              url: await this.storage.downloadUrl(asset.path),
              thumbnailUrl: `/api/outfits/photos/${asset.id}/thumbnail`,
            })),
          ),
        })),
      ),
    };
  }

  async classify(campaignId: string, actor: string) {
    await this.ensureCampaign(campaignId);
    const classifier = this.classifiers.get();
    if (!classifier.available)
      throw new BadRequestException(
        "Chưa cấu hình được model nhận diện áo (thiếu OUTFIT_CLASSIFIER_URL hoặc OUTFIT_CLASSIFIER_MODEL). Hãy gán nhãn thủ công hoặc bổ sung cấu hình rồi khởi động lại backend.",
      );
    const assets = await this.outfits.findUnclassifiedAssets(campaignId);
    const concurrency = Math.min(
      16,
      Math.max(
        1,
        Number(
          this.config.get(
            "OUTFIT_CLASSIFIER_CONCURRENCY",
            String(DEFAULT_CLASSIFY_CONCURRENCY),
          ),
        ) || DEFAULT_CLASSIFY_CONCURRENCY,
      ),
    );
    let labelled = 0;
    let undecided = 0;
    let failed = 0;
    const failureReasons: string[] = [];
    for (let offset = 0; offset < assets.length; offset += concurrency) {
      const chunk = assets.slice(offset, offset + concurrency);
      const results = await Promise.all(
        chunk.map(async (asset) => {
          try {
            const original = await this.storage.read(asset.path);
            // Ảnh đăng ký có thể là ảnh máy ảnh hàng trăm megapixel. Model chỉ
            // cần nhìn trang phục, không cần file gốc; hạ xuống cạnh tối đa
            // 1.600px giảm mạnh payload/VRAM và tránh giới hạn pixel an toàn
            // của endpoint inference. File gốc trong storage không bị sửa.
            const classifierImage = await sharp(original, {
              limitInputPixels: false,
            })
              .rotate()
              .resize({
                width: 1600,
                height: 1600,
                fit: "inside",
                withoutEnlargement: true,
              })
              .jpeg({ quality: 82, mozjpeg: true })
              .toBuffer();
            return await classifier.classify(
              classifierImage.toString("base64"),
              "image/jpeg",
            );
          } catch (reason) {
            if (failureReasons.length < 3)
              failureReasons.push(
                reason instanceof Error ? reason.message : "Lỗi không xác định.",
              );
            return null;
          }
        }),
      );
      for (const [index, result] of results.entries()) {
        if (!result) {
          failed += 1;
          continue;
        }
        if (result.outfit === AssetRole.UNCLASSIFIED) {
          undecided += 1;
          continue;
        }
        await this.outfits.updateLabel(
          chunk[index].id,
          result.outfit,
          "ai",
          result.confidence,
        );
        labelled += 1;
      }
    }
    await this.audit.write(actor, "outfits.classify", "campaign", campaignId, {
      classifier: classifier.name,
      scanned: assets.length,
      labelled,
      undecided,
      failed,
    });
    return {
      scanned: assets.length,
      labelled,
      undecided,
      failed,
      failureReason: failureReasons[0] ?? null,
    };
  }

  async setLabel(assetId: string, dto: SetOutfitLabelDto, actor: string) {
    const asset = await this.outfits.findAsset(assetId);
    if (!asset || !asset.studentId)
      throw new NotFoundException("Không tìm thấy ảnh nguồn.");
    if (asset.origin === AssetOrigin.SYNTHESIZED)
      throw new BadRequestException(
        "Ảnh do hệ thống ghép không đổi nhãn được. Hãy loại ảnh ở hàng duyệt để ghép lại.",
      );
    // Nhãn người đặt luôn thắng nhãn AI, và không kèm điểm tin cậy vì đó là
    // quyết định chứ không phải phỏng đoán.
    await this.outfits.updateLabel(assetId, dto.role, "operator", null);
    await this.audit.write(actor, "outfits.label", "asset", assetId, {
      from: asset.role,
      to: dto.role,
    });
    return { id: assetId, role: dto.role, classifiedBy: "operator" };
  }

  /** Thumbnail nhẹ cho bảng, tránh decode ảnh gốc rất lớn khi cuộn. */
  async thumbnail(assetId: string) {
    const asset = await this.outfits.findAsset(assetId);
    if (!asset || !asset.studentId)
      throw new NotFoundException("Không tìm thấy ảnh nguồn.");
    const original = await this.storage.read(asset.path);
    return sharp(original, { limitInputPixels: false })
      .rotate()
      .resize({ width: 160, height: 160, fit: "cover", position: "attention" })
      .jpeg({ quality: 72, mozjpeg: true })
      .toBuffer();
  }

  async prepare(campaignId: string, actor: string, studentIds?: string[]) {
    return this.prepareSlots(campaignId, actor, studentIds);
  }

  /**
   * Gom sinh viên CHƯA có ảnh ghép lễ phục (và có ảnh nguồn) thành seed job.
   * Dùng chung cho lần chuẩn bị đầu và cho việc nạp bổ sung giữa chừng.
   */
  private async collectGraduationSeeds(
    campaignId: string,
    studentIds?: string[],
    graduationPrompt?: string,
  ) {
    const selected = studentIds?.length ? new Set(studentIds) : null;
    const students = (await this.outfits.findStudentsWithSources(campaignId)).filter(
      (student) => !selected || selected.has(student.id),
    );
    const existing = await this.outfits.findExistingOutfitSlots(campaignId);
    const seeds: OutfitJobSeed[] = [];
    let skippedExisting = 0;
    let skippedBannerOnly = 0;
    for (const student of students) {
      // Y khoa thuộc luồng banner. Chặn ngay từ khâu dựng job để họ không bao
      // giờ lọt vào lô ghép lễ phục, kể cả khi bấm "Nạp thêm từ API".
      if (isBannerOnlyStudent(student)) {
        skippedBannerOnly += 1;
        continue;
      }
      if (existing.has(`${student.id}:${JobSlot.OUTFIT_GRADUATION}`)) {
        skippedExisting += 1;
        continue;
      }
      // Registration photos imported from the real student API start as
      // UNCLASSIFIED. This focused flow deliberately uses that original photo
      // directly; it must not wait for the unrelated outfit-classification step.
      const source =
        student.assets.find((asset) => asset.origin === AssetOrigin.UPLOADED) ??
        student.assets[0];
      if (!source) continue;
      seeds.push({
        studentId: student.id,
        slot: JobSlot.OUTFIT_GRADUATION,
        sourceAssetId: source.id,
        // A campaign-specific prompt takes precedence so operations can tune the
        // ceremonial try-on without changing the default for other campaigns.
        prompt: graduationPrompt?.trim() || STANDALONE_GRADUATION_TRY_ON_PROMPT,
      });
    }
    return { seeds, skippedExisting, skippedBannerOnly };
  }

  /** Standalone ceremonial workflow: one source portrait + one gown template. */
  prepareGraduation(campaignId: string, actor: string, studentIds?: string[]) {
    return this.locks.run(
      campaignId,
      "outfits.prepare-graduation",
      "Đang có người chia lô ghép lễ phục cho đợt này. Chờ xong rồi thử lại.",
      () => this.prepareGraduationLocked(campaignId, actor, studentIds),
    );
  }

  private async prepareGraduationLocked(
    campaignId: string,
    actor: string,
    studentIds?: string[],
  ) {
    const campaign = await this.ensureCampaign(campaignId);
    const { seeds, skippedExisting } = await this.collectGraduationSeeds(
      campaignId,
      studentIds,
      campaign.graduationPrompt,
    );

    if (!seeds.length) {
      if (skippedExisting)
        return { batches: 0, jobs: 0, batchIds: [], skippedExisting, alreadyPrepared: true };
      throw new BadRequestException("Không có ảnh nguồn nào từ API để ghép lễ phục.");
    }
    if (!campaign.assets.some((asset) => asset.role === AssetRole.GRADUATION_TEMPLATE))
      throw new BadRequestException("Đợt tốt nghiệp chưa có ảnh mẫu lễ phục.");

    const maxSize = Math.min(200, Math.max(1, Number(this.config.get("BATCH_MAX_SIZE", "200"))));
    const offset = await this.outfits.countOutfitBatches(campaignId);
    const groups = Array.from({ length: Math.ceil(seeds.length / maxSize) }, (_, index) => ({
      name: `Lô ghép lễ phục ${offset + index + 1}`,
      jobs: seeds.slice(index * maxSize, (index + 1) * maxSize),
    }));
    const created = await this.outfits.createBatches(campaignId, groups);
    await this.audit.write(actor, "outfits.prepare_graduation", "campaign", campaignId, {
      batches: created.length,
      jobs: seeds.length,
      source: "real_student_api",
    });
    return {
      batches: created.length,
      jobs: seeds.length,
      batchIds: created.map((batch) => batch.id),
      skippedExisting,
      alreadyPrepared: false,
    };
  }

  private async prepareSlots(
    campaignId: string,
    actor: string,
    studentIds?: string[],
    onlySlot?: OutfitSlot,
  ) {
    const campaign = await this.ensureCampaign(campaignId);
    const selected = studentIds?.length ? new Set(studentIds) : null;
    const students = (await this.outfits.findStudentsWithSources(campaignId)).filter(
      (student) => !selected || selected.has(student.id),
    );
    if (selected && !students.length)
      throw new BadRequestException("Không có sinh viên hợp lệ nào được chọn để ghép ảnh.");
    const existing = await this.outfits.findExistingOutfitSlots(campaignId);
    const seeds: OutfitJobSeed[] = [];
    let skippedExisting = 0;
    for (const student of students) {
      const plan = this.planFor(student);
      for (const need of plan.needs.filter((item) => !onlySlot || item.slot === onlySlot)) {
        if (existing.has(`${student.id}:${need.slot}`)) {
          skippedExisting += 1;
          continue;
        }
        seeds.push({
          studentId: student.id,
          slot: need.slot,
          sourceAssetId: need.sourceAssetId,
          prompt: this.promptFor(campaign, need.slot),
        });
      }
    }
    // Người vận hành có thể bấm lại sau khi trang chậm hoặc sau refresh. Nếu
    // toàn bộ job đã tồn tại thì đây là thao tác hợp lệ, không phải lỗi gán
    // nhãn; trả trạng thái idempotent để UI đưa họ sang theo dõi lô/hàng duyệt.
    if (!seeds.length) {
      if (skippedExisting) {
        return {
          batches: 0,
          jobs: 0,
          batchIds: [],
          skippedExisting,
          alreadyPrepared: true,
        };
      }
      throw new BadRequestException(
        "Không có ảnh nào cần ghép. Hãy gán nhãn cho ảnh còn thiếu hoặc bổ sung ảnh nguồn.",
      );
    }
    // Chặn ở đây thay vì để từng job chết trong worker: thiếu ảnh mẫu áo thì
    // không job nào ghép được, báo ngay lúc bấm nút vẫn hơn.
    const missingTemplates = [
      ...new Set(seeds.map((seed) => SLOT_REFERENCE_ROLE[seed.slot as OutfitSlot])),
    ].filter((role) => !campaign.assets.some((asset) => asset.role === role));
    if (missingTemplates.length)
      throw new BadRequestException(
        `Đợt tốt nghiệp chưa có ${missingTemplates
          .map((role) =>
            role === AssetRole.BLOUSE_TEMPLATE ? "ảnh mẫu áo blouse" : "ảnh mẫu lễ phục",
          )
          .join(" và ")}. Hãy tải lên ở bước Cấu hình đợt trước khi ghép áo.`,
      );
    const maxSize = Math.min(
      200,
      Math.max(1, Number(this.config.get("BATCH_MAX_SIZE", "200"))),
    );
    const offset = await this.outfits.countOutfitBatches(campaignId);
    const groups = Array.from(
      { length: Math.ceil(seeds.length / maxSize) },
      (_, index) => ({
        name: `Lô ghép áo ${offset + index + 1}`,
        jobs: seeds.slice(index * maxSize, (index + 1) * maxSize),
      }),
    );
    const created = await this.outfits.createBatches(campaignId, groups);
    await this.audit.write(actor, "outfits.prepare", "campaign", campaignId, {
      batches: created.length,
      jobs: seeds.length,
    });
    return {
      batches: created.length,
      jobs: seeds.length,
      batchIds: created.map((batch) => batch.id),
      skippedExisting,
      alreadyPrepared: false,
    };
  }

  /**
   * Quyết định một sinh viên đang ở đâu trong bước ghép áo. Thứ tự kiểm tra
   * quan trọng: ảnh chưa gán nhãn phải được xử lý trước khi kết luận thiếu vai,
   * vì ảnh đó có thể chính là vai đang thiếu.
   */
  private planFor(student: StudentWithSources): OutfitPlan {
    const roles = student.assets.map((asset) => asset.role);
    const missingRoles = REQUIRED_ROLES.filter((role) => !roles.includes(role));
    if (!student.assets.length)
      return {
        state: "no_photo",
        missingRoles,
        needs: [],
        reason: "Chưa có ảnh nguồn nào.",
      };
    if (!missingRoles.length)
      return { state: "ready", missingRoles: [], needs: [], reason: "Đủ hai ảnh." };
    if (roles.includes(AssetRole.UNCLASSIFIED))
      return {
        state: "needs_label",
        missingRoles,
        needs: [],
        reason: "Còn ảnh chưa gán nhãn áo.",
      };
    const usable = roles.filter((role) => USABLE_SOURCE_ROLES.includes(role));
    if (!usable.length)
      return {
        state: "no_photo",
        missingRoles,
        needs: [],
        reason: "Không có ảnh nào dùng làm nguồn ghép được.",
      };
    const needs: OutfitNeed[] = [];
    for (const targetRole of missingRoles) {
      const sourceRole = pickSourceRole(usable, targetRole);
      if (!sourceRole) continue;
      const source = this.pickSourceAsset(student, sourceRole);
      if (!source) continue;
      needs.push({
        slot: ROLE_SLOT[targetRole as "BLOUSE" | "GRADUATION"],
        targetRole,
        sourceAssetId: source.id,
      });
    }
    return {
      state: "needs_synthesis",
      missingRoles,
      needs,
      reason: `Sẽ ghép ${needs.length} ảnh từ ảnh sẵn có.`,
    };
  }

  /** Ưu tiên ảnh sinh viên tự nộp: ghép từ ảnh gốc ít rủi ro sai mặt hơn ghép từ ảnh đã ghép. */
  private pickSourceAsset(student: StudentWithSources, role: AssetRole) {
    const candidates = student.assets.filter((asset) => asset.role === role);
    return (
      candidates.find((asset) => asset.origin === AssetOrigin.UPLOADED) ??
      candidates[0]
    );
  }

  private promptFor(
    campaign: { blousePrompt: string; graduationPrompt: string },
    slot: OutfitSlot,
  ) {
    const custom =
      slot === JobSlot.OUTFIT_BLOUSE
        ? campaign.blousePrompt
        : campaign.graduationPrompt;
    return custom.trim() || DEFAULT_OUTFIT_PROMPTS[slot];
  }

  private async ensureCampaign(campaignId: string) {
    const campaign = await this.outfits.findCampaign(campaignId);
    if (!campaign) throw new NotFoundException("Không tìm thấy đợt tốt nghiệp.");
    return campaign;
  }

  private async ensureStudents(campaignId: string) {
    await this.ensureCampaign(campaignId);
    return this.outfits.findStudentsWithSources(campaignId);
  }
}
