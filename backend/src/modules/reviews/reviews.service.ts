import { AssetOrigin, AssetRole, GenerationStatus, JobSlot, OutputKind, ReviewDecision } from "@prisma/client";
import type { MultipartFile } from "@fastify/multipart";
import sharp from "sharp";
import { InjectQueue } from "@nestjs/bullmq";
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Queue } from "bullmq";
import { checkImageIntegrity } from "../../common/images/image-integrity";
import { StorageService } from "../../common/storage/storage.service";
import { AuditService } from "../audit/audit.service";
import { BatchesService } from "../batches/batches.service";
import { ClaimReviewDto, ReviewDecisionDto } from "./dto/review-decision.dto";
import { ListReviewsDto } from "./dto/list-reviews.dto";
import {
  SLOT_TARGET_ROLE,
  buildRetryBannerPrompt,
} from "../outfits/outfit.types";
import { ReviewsRepository } from "./reviews.repository";
import { BannerComparisonService } from "./banner-comparison.service";
import { PromptRefinerService } from "./prompt-refiner.service";

const MIME_EXTENSION: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

@Injectable()
export class ReviewsService {
  constructor(
    @Inject(ReviewsRepository) private readonly reviews: ReviewsRepository,
    @Inject(StorageService) private readonly storage: StorageService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(BatchesService) private readonly batches: BatchesService,
    @InjectQueue("image-generation") private readonly queue: Queue,
    @InjectQueue("cutout") private readonly cutoutQueue: Queue,
    @Inject(BannerComparisonService)
    private readonly bannerComparison: BannerComparisonService,
    @Inject(PromptRefinerService)
    private readonly promptRefiner: PromptRefinerService,
  ) {}

  async list(campaignId: string, query: ListReviewsDto) {
    // Fastify may omit optional query keys entirely, bypassing the DTO field
    // initializer. Keep the review queue usable when the client relies on
    // its documented defaults.
    const page = Math.max(1, Number(query.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize ?? 50)));
    const result = await this.reviews.list(
      campaignId,
      query.reviewer,
      query.tier,
      query.kind,
      query.className,
      page,
      pageSize,
    );
    return {
      ...result,
      items: await Promise.all(result.items.map(async (job) => {
        const isOriginalUsed = Boolean(job.sourceAsset && job.outputPath === job.sourceAsset.path);
        const sourceCutout = job.student.assets.find(
          (a) => a.origin === AssetOrigin.SYNTHESIZED && a.sourceAssetId,
        );
        const generated = isOriginalUsed
          ? (job.outputs.find((o) => o.path === job.outputPath) ?? job.outputs.find((o) => o.kind === OutputKind.GENERATED) ?? job.outputs[0])
          : (job.outputs.find((o) => o.kind === OutputKind.GENERATED) ?? job.outputs[0]);
        const cutout = isOriginalUsed && sourceCutout
          ? {
              id: sourceCutout.id,
              jobId: job.id,
              kind: OutputKind.CUTOUT,
              path: sourceCutout.path,
              mimeType: sourceCutout.mimeType,
              size: sourceCutout.size,
              width: 600,
              height: 900,
              checksum: sourceCutout.checksum,
              createdAt: sourceCutout.createdAt,
            }
          : (job.outputs.find((o) => o.kind === OutputKind.CUTOUT) ?? null);
        return {
        ...job,
        output: generated
          ? {
              ...generated,
              url: await this.storage.downloadUrl(generated.path),
            }
          : null,
        cutoutOutput: cutout
          ? {
              ...cutout,
              url: await this.storage.downloadUrl(cutout.path),
            }
          : null,
        sourcePhoto: job.sourceAsset
          ? {
              ...job.sourceAsset,
              url: await this.storage.downloadUrl(job.sourceAsset.path),
            }
          : job.slot === JobSlot.BANNER && job.student.assets[0]
            ? {
                ...job.student.assets[0],
                url: await this.storage.downloadUrl(job.student.assets[0].path),
              }
            : null,
        sources: Object.fromEntries(
          await Promise.all(job.student.assets.map(async (asset) => [
            asset.role.toLowerCase(),
            { ...asset, url: await this.storage.downloadUrl(asset.path) },
          ])),
        ),
        references: Object.fromEntries(
          await Promise.all(
            job.campaign.assets
              .filter((asset) => asset.role !== AssetRole.TEMPLATE)
              .map(async (asset) => [
                asset.role === AssetRole.DIPLOMA_TEMPLATE
                  ? "diploma"
                  : asset.role === AssetRole.BLOUSE_TEMPLATE
                    ? "blouse"
                    : "graduation",
                { ...asset, url: await this.storage.downloadUrl(asset.path) },
              ]),
          ),
        ),
        template: job.campaign.assets[0]
          ? {
              ...job.campaign.assets[0],
              url: await this.storage.downloadUrl(job.campaign.assets[0].path),
            }
          : null,
        outputs: undefined,
      };
      })),
    };
  }

  async claim(id: string, dto: ClaimReviewDto) {
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    if (!(await this.reviews.claim(id, dto.reviewer, expiresAt)).count)
      throw new ConflictException("Ảnh đang được người khác duyệt.");
    return { id, assignedTo: dto.reviewer, lockExpiresAt: expiresAt };
  }

  async analyzeBanner(id: string, reviewer: string) {
    const job = await this.reviews.findForBannerComparison(id);
    if (!job || job.slot !== JobSlot.BANNER || !job.outputs[0])
      throw new NotFoundException("Không tìm thấy banner cần phân tích.");
    const template = job.campaign.assets[0];
    const identity = job.student.assets[0];
    if (!template || !identity)
      throw new BadRequestException(
        "Banner cần có ảnh mẫu và ảnh gốc sinh viên để phân tích.",
      );

    const result = await this.bannerComparison.compare({
      candidate: await this.storage.read(job.outputs[0].path),
      candidateMimeType: job.outputs[0].mimeType,
      template: await this.storage.read(template.path),
      templateMimeType: template.mimeType,
      identity: await this.storage.read(identity.path),
      identityMimeType: identity.mimeType,
    });
    await this.audit.write(reviewer, "review.banner_analyze", "generation_job", id, {
      verdict: result.verdict,
      score: result.score,
      issueCount: result.issues.length,
      available: result.available,
    });
    return result;
  }

  /** Return any approved result to review while retaining its image and audit trail. */
  async reopenApprovedBanner(id: string, reviewer: string) {
    const reopened = await this.reviews.reopenApproved(id);
    if (!reopened.count)
      throw new NotFoundException(
        "KhÃ´ng tÃ¬m tháº¥y banner Ä‘Ã£ duyá»‡t Ä‘á»ƒ Ä‘Æ°a láº¡i vÃ o hÃ ng kiá»ƒm tra.",
      );
    await this.audit.write(reviewer, "review.reopened", "generation_job", id, {
      status: GenerationStatus.REVIEW_REQUIRED,
    });
    return { id, status: GenerationStatus.REVIEW_REQUIRED };
  }

  /**
   * Thay ảnh AI bằng ảnh người duyệt tự tải lên khi muốn can thiệp trực tiếp.
   * Ảnh vẫn ở lại hàng duyệt để người duyệt bấm Chấp nhận xác nhận lần cuối.
   */
  async replaceWithManualUpload(
    id: string,
    file: MultipartFile | undefined,
    reviewer: string,
  ) {
    const job = await this.reviews.findForManualUpload(id);
    if (!job) throw new NotFoundException("Không tìm thấy ảnh cần thay.");
    if (job.slot === JobSlot.BANNER)
      throw new BadRequestException(
        "Chỉ thay ảnh tay được ở hàng duyệt lễ phục.",
      );
    if (
      job.status !== GenerationStatus.REVIEW_REQUIRED &&
      job.status !== GenerationStatus.SUSPICIOUS
    )
      throw new BadRequestException("Chỉ thay được ảnh đang trong hàng duyệt.");
    if (!file) throw new BadRequestException("Chưa chọn ảnh để tải lên.");
    if (!file.mimetype.startsWith("image/"))
      throw new BadRequestException("File tải lên không phải ảnh.");
    const buffer = await file.toBuffer();
    const meta = await sharp(buffer).metadata();
    if (!meta.width || !meta.height)
      throw new BadRequestException("Không đọc được kích thước ảnh tải lên.");
    const extension = MIME_EXTENSION[file.mimetype] ?? "jpg";
    // Đổi tên theo đúng quy ước output ({studentCode}-{jobId}), gắn "manual" và
    // timestamp để phân biệt ảnh tải tay và không đè ảnh đã lưu.
    const path = `${job.campaignId}/outfits/${job.slot.toLowerCase()}/${job.student.studentCode}-${job.id}-manual-${Date.now()}.${extension}`;
    const stored = await this.storage.save(path, buffer);
    const output = await this.reviews.attachManualOutput(job.id, {
      ...stored,
      mimeType: file.mimetype,
      width: meta.width,
      height: meta.height,
    });
    // Tự động tách nền ngay cho ảnh tải lên thủ công để ảnh cutout luôn đồng bộ
    try {
      await this.cutoutQueue.add(
        "cutout",
        { generationId: job.id, imagePath: stored.path },
        {
          jobId: `cutout-manual-${job.id}-${Date.now()}`,
          priority: 1,
          removeOnComplete: 1000,
          removeOnFail: 2000,
        },
      );
    } catch {
      // Không chặn luồng nếu queue bận
    }
    await this.audit.write(reviewer, "review.manual_upload", "generation_job", id, {
      path: stored.path,
      fileName: file.filename,
      slot: job.slot,
    });
    return {
      id,
      output: { ...output, url: await this.storage.downloadUrl(stored.path) },
    };
  }

  async decide(id: string, dto: ReviewDecisionDto) {
    const job = await this.reviews.findForDecision(id);
    const primaryOutput =
      job?.outputs.find((o) => o.kind === OutputKind.CUTOUT) ??
      job?.outputs.find((o) => o.kind === OutputKind.GENERATED) ??
      job?.outputs[0];
    if (!job || !primaryOutput)
      throw new NotFoundException("Không tìm thấy ảnh cần duyệt.");
    if (dto.decision === ReviewDecision.REJECTED && !dto.reason?.trim())
      throw new BadRequestException("Phải chọn lý do khi loại ảnh.");
    if (
      job.assignedTo &&
      job.assignedTo !== dto.reviewer &&
      job.lockExpiresAt &&
      job.lockExpiresAt > new Date()
    )
      throw new ConflictException("Ảnh đang được người khác duyệt.");
    const promoteRole = this.promoteRoleFor(job.slot, dto.decision);
    const note = dto.reason?.trim() ?? "";
    const retryPrompt =
      dto.decision !== ReviewDecision.REJECTED
        ? undefined
        : job.slot === JobSlot.BANNER
          ? buildRetryBannerPrompt(note)
          : // Luồng lễ phục: nhờ Gemma hòa giải ghi chú sửa với prompt gốc để
            // ghi chú mới không chỏi prompt cũ; lỗi/không cấu hình thì gộp thô.
            await this.promptRefiner.refineOrFallback(job.prompt, note, () =>
              this.buildRetryPrompt(job.prompt, note),
            );
    // "Dùng ảnh gốc": khi ảnh sinh viên đã chuẩn sẵn, lấy thẳng ảnh gốc làm ảnh
    // nguồn thay cho ảnh AI. Chỉ áp dụng lúc duyệt đạt ảnh ghép (promoteRole).
    // "Dùng ảnh gốc": vừa promote ảnh gốc làm ảnh nguồn cho banner, VỪA thay ảnh
    // hiển thị/giao nộp (output) sang chính ảnh gốc để kết quả thực sự đổi.
    let promoteOverride: {
      path: string;
      mimeType: string;
      size: number;
      checksum: string;
    } | null = null;
    let replaceOutput: {
      path: string;
      mimeType: string;
      size: number;
      checksum: string;
      width: number;
      height: number;
    } | null = null;
    if (dto.useOriginal && promoteRole) {
      if (!job.sourceAsset)
        throw new BadRequestException(
          "Ảnh này không có ảnh gốc sinh viên để dùng thay ảnh AI.",
        );
      const src = job.sourceAsset;
      promoteOverride = {
        path: src.path,
        mimeType: src.mimeType,
        size: src.size,
        checksum: src.checksum,
      };
      // Phải giải mã thật, không chỉ đọc metadata: ảnh HEIC cắt cụt vẫn khai
      // đúng kích thước nhưng xem không được, đem giao nộp là hỏng việc.
      const meta = await checkImageIntegrity(await this.storage.read(src.path));
      if (!meta.ok)
        throw new BadRequestException(
          `Không dùng được ảnh gốc để thay ảnh AI: ${meta.reason}`,
        );
      replaceOutput = {
        path: src.path,
        mimeType: src.mimeType,
        size: src.size,
        checksum: src.checksum,
        width: meta.width,
        height: meta.height,
      };
    }
    await this.reviews.decide(
      job,
      primaryOutput,
      dto.decision,
      dto.reviewer,
      promoteRole,
      dto.reason,
      retryPrompt,
      promoteOverride,
      replaceOutput,
    );
    if (dto.decision === ReviewDecision.REJECTED) {
      const attempts = Number(this.config.get("GENERATION_MAX_RETRIES", "3"));
      await this.queue.add(
        job.slot === JobSlot.BANNER ? "regenerate-banner" : "regenerate-outfit",
        { generationId: id, batchId: job.batchId },
        {
          jobId: `regenerate-${id}-${Date.now()}`,
          attempts,
          backoff: { type: "exponential", delay: 5000 },
          priority: 1,
          removeOnComplete: 1000,
          removeOnFail: 2000,
        },
      );
    }
    // Ảnh ghép vừa được duyệt đạt: nếu sinh viên nhờ đó đủ hai ảnh thì tạo và
    // chạy banner cho riêng người này ngay, không chờ cả lô ghép áo xong. Việc
    // tạo lô/job do BatchesService lo (nó biết BATCH_MAX_SIZE và cách xếp lô);
    // gọi thừa cũng an toàn vì nó trả queued:false thay vì ném lỗi.
    const banner = promoteRole
      ? await this.batches.enqueueBannerForStudent(
          job.campaignId,
          job.studentId,
          dto.reviewer,
        )
      : null;

    await this.audit.write(
      dto.reviewer,
      "review.decide",
      "generation_job",
      id,
      {
        decision: dto.decision,
        reason: dto.reason,
        slot: job.slot,
        promotedRole: promoteRole,
        usedOriginal: Boolean(promoteOverride),
        bannerQueued: banner?.queued ?? false,
      },
    );
    return {
      id,
      decision: dto.decision,
      regenerationQueued: dto.decision === ReviewDecision.REJECTED,
      promotedRole: promoteRole,
      bannerQueued: banner?.queued ?? false,
    };
  }

  /**
   * Chỉ ảnh ghép áo được duyệt đạt mới trở thành ảnh nguồn. Đây là cửa duy nhất
   * biến ảnh do AI sinh ra thành ảnh dùng được cho banner.
   */
  private promoteRoleFor(
    slot: JobSlot,
    decision: ReviewDecision,
  ): AssetRole | null {
    if (decision !== ReviewDecision.APPROVED) return null;
    if (slot === JobSlot.BANNER) return null;
    return SLOT_TARGET_ROLE[slot];
  }

  private buildRetryPrompt(prompt: string, note: string) {
    return `${prompt}\n\nREVIEWER CORRECTION FOR THIS RETRY: The previous output was rejected. Correct this specific issue: ${note}\nPreserve every unaffected requirement above, especially identity, anatomy, clothing, framing and background. Return one replacement image only.`;
  }
}
