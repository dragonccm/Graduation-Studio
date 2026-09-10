import {
  AssetOrigin,
  AssetRole,
  BatchStatus,
  CampaignStatus,
  GenerationStatus,
  JobSlot,
  OutputKind,
} from "@prisma/client";
import { InjectQueue, Processor, WorkerHost } from "@nestjs/bullmq";
import { Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Job, Queue } from "bullmq";
import { PrismaService } from "../../common/prisma.service";
import { normalizeReferenceImage } from "../../common/images/reference-image-normalizer";
import { StorageService } from "../../common/storage/storage.service";
import { AuditService } from "../audit/audit.service";
import {
  CAMPAIGN_TEMPLATE_ROLES,
  DEFAULT_BANNER_PROMPT,
  SLOT_REFERENCE_ROLE,
} from "../outfits/outfit.types";
import { AutoCheckService } from "./auto-check/auto-check.service";
import {
  BannerLayoutInspectorService,
  type BannerLayoutInspection,
} from "./auto-check/banner-layout-inspector.service";
import { BannerCanvasService } from "./banner-canvas.service";
import { DispatchThrottleService } from "./dispatch-throttle.service";
import { ProviderFactory } from "./providers/provider.factory";
import { CutoutService } from "../cutout/cutout.service";

type GenerationJobData = { generationId: string; batchId: string };

/** Provider đã xác nhận task hỏng; lần khôi phục sau phải tạo task mới. */
class ProviderTaskFailedError extends Error {}

/** Ảnh ghép áo là ảnh chân dung, không theo tỷ lệ banner của đợt. */
const OUTFIT_ASPECT_RATIO = "3:4";

/** A repair attempt sends the locked template first to anchor geometry. */
const LAYOUT_REPAIR_MARKER = "AUTOMATED LAYOUT REPAIR - TEMPLATE FIRST";

@Injectable()
// Mỗi tác vụ giữ kết nối/poll provider trong suốt vòng đời tạo ảnh. Chạy 3
// worker song song giúp tăng gấp 3 lần tốc độ xử lý hàng đợi banner lớn.
@Processor("image-generation", { concurrency: 3 })
export class GenerationsProcessor extends WorkerHost {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(ProviderFactory) private readonly providers: ProviderFactory,
    @Inject(StorageService) private readonly storage: StorageService,
    @Inject(AutoCheckService) private readonly autoCheck: AutoCheckService,
    @Inject(BannerLayoutInspectorService)
    private readonly layoutInspector: BannerLayoutInspectorService,
    @Inject(BannerCanvasService) private readonly canvas: BannerCanvasService,
    @Inject(DispatchThrottleService)
    private readonly throttle: DispatchThrottleService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CutoutService) private readonly cutout: CutoutService,
    @InjectQueue("cutout") private readonly cutoutQueue: Queue,
  ) {
    super();
  }

  async process(queueJob: Job<GenerationJobData>) {
    let resetProviderTask = false;
    try {
      const generation = await this.loadGeneration(queueJob.data.generationId);
      if (!generation) return;
      // BullMQ may redeliver after the durable DB transaction succeeded but the
      // worker died before acknowledging the queue item. Never generate twice.
      if (
        new Set<GenerationStatus>([
          GenerationStatus.REVIEW_REQUIRED,
          GenerationStatus.SUSPICIOUS,
          GenerationStatus.APPROVED,
        ]).has(generation.status)
      ) {
        await this.updateBatchProgress(generation.batchId);
        return;
      }
      if (generation.batch.status === BatchStatus.PAUSED)
        throw new Error("Lô đang tạm dừng.");
      const provider = this.providers.get();
      const isOutfit = generation.slot !== JobSlot.BANNER;
      await this.markProcessing(generation.batchId, generation.campaignId);
      let providerTaskId = generation.mediaId;
      const isStaleError = generation.error && (
        generation.error.includes("403") || 
        generation.error.includes("expired") || 
        generation.error.includes("quá thời gian") ||
        generation.error.includes("timeout")
      );
      if (isStaleError) {
        console.log(`[Processor] Stale mediaId or expired URL detected for job ${generation.id}. Clearing mediaId to force regeneration.`);
        providerTaskId = null;
      }

      if (!providerTaskId) {
        // Older automatic layout-repair jobs used a synthetic, coordinate-heavy
        // prompt. Restore them to the template-led standard prompt instead of
        // letting that stale instruction create another divergent banner.
        const prompt =
          !isOutfit && generation.prompt.startsWith(LAYOUT_REPAIR_MARKER)
            ? DEFAULT_BANNER_PROMPT
            : generation.prompt;
        const references = this.requireReferences(generation);
        const imagesBase64 = await Promise.all(
          references.map(async (asset) => {
            const original = await this.storage.read(asset.path);
            const normalized = await normalizeReferenceImage(original);
            return normalized.buffer.toString("base64");
          }),
        );
        await this.prisma.generationJob.update({
          where: { id: generation.id },
          data: {
            status: GenerationStatus.CREATING,
            provider: provider.name,
            model: provider.model,
            attempt: { increment: 1 },
            error: null,
            ...(prompt !== generation.prompt ? { prompt } : {}),
          },
        });
        await this.throttle.wait();
        providerTaskId = (
          await provider.createTask({
            prompt,
            imagesBase64,
            aspectRatio: isOutfit
              ? OUTFIT_ASPECT_RATIO
              : generation.campaign.aspectRatio,
          })
        ).providerTaskId;
        await this.prisma.generationJob.update({
          where: { id: generation.id },
          data: { mediaId: providerTaskId, status: GenerationStatus.PENDING },
        });
      }
      let imageUrl: string;
      try {
        imageUrl = await this.waitForResult(providerTaskId);
      } catch (reason) {
        // Lỗi kết nối, timeout hoặc API tạm dừng không chứng minh task đã hỏng.
        // Giữ mediaId để khi provider hoạt động lại worker poll/tải tiếp task cũ.
        // Chỉ xóa khi provider trả trạng thái failed một cách tường minh.
        resetProviderTask = reason instanceof ProviderTaskFailedError;
        throw reason;
      }
      await this.prisma.generationJob.update({
        where: { id: generation.id },
        data: { status: GenerationStatus.DOWNLOADING },
      });
      const buffer = await provider.downloadResult(imageUrl);
      await this.prisma.generationJob.update({
        where: { id: generation.id },
        data: { status: GenerationStatus.AUTO_CHECK },
      });
      // Do not run generic foreground matting here. It cannot distinguish the
      // overlapping people, diploma and template details from a background, so
      // it can cut away real banner pixels. Transparency is requested directly
      // from the provider; if it ignores that request we keep the full image
      // intact for manual review rather than deliver a damaged banner.
      const foreground = buffer;
      const check = await this.autoCheck.inspect(
        foreground,
        isOutfit ? null : generation.campaign.aspectRatio,
      );
      if (!check.valid) {
        resetProviderTask = true;
        throw new Error(
          `Ảnh không đạt kiểm tra tự động: ${check.issues.join(", ")}`,
        );
      }
      const providerExtension =
        check.format === "png"
          ? "png"
          : check.format === "webp"
            ? "webp"
            : "jpg";
      // Auto-check đo ảnh thô đúng như provider tạo ra; đưa về khung của ảnh
      // mẫu chỉ sau khi đã đạt, nếu không phép đo tỷ lệ sẽ tự nó vô nghĩa.
      const canvas = isOutfit
        ? {
            buffer: foreground,
            width: check.width,
            height: check.height,
            resized: false,
            format: undefined,
          }
        : await this.fitBannerToTemplate(generation, foreground, check);
      const extension = canvas.format ?? providerExtension;
      const mimeType =
        extension === "png"
          ? "image/png"
          : extension === "webp"
            ? "image/webp"
            : "image/jpeg";
      const layout = isOutfit
        ? undefined
        : await this.inspectBannerLayout(generation, canvas.buffer, mimeType);
      const stored = await this.storage.save(
        isOutfit
          ? `${generation.campaignId}/outfits/${generation.slot.toLowerCase()}/${generation.student.studentCode}-${generation.id}.${extension}`
          : `${generation.campaignId}/outputs/${generation.student.studentCode}-${generation.id}.${extension}`,
        canvas.buffer,
      );
      await this.prisma.$transaction([
        this.prisma.generationOutput.create({
          data: {
            jobId: generation.id,
            kind: OutputKind.GENERATED,
            mimeType,
            width: canvas.width,
            height: canvas.height,
            ...stored,
          },
        }),
        this.prisma.generationJob.update({
          where: { id: generation.id },
          data: {
            status: this.nextStatusAfterGeneration(
              isOutfit,
              generation.student.photoEditPreference,
              layout?.needsDetailedReview,
            ),
            outputPath: stored.path,
            autoCheckResult: layout ? { ...check, layout } : check,
            error: null,
          },
        }),
      ]);
      if (
        isOutfit &&
        this.cutout.enabled() &&
        this.cutout.needsCutout(generation.student.photoEditPreference)
      ) {
        await this.enqueueCutout(generation.id, generation.batchId);
      }
      await this.audit.write(
        "worker",
        "generation.ready_for_review",
        "generation_job",
        generation.id,
        {
          batchId: generation.batchId,
          provider: provider.name,
          slot: generation.slot,
          layout,
        },
      );
      await this.updateBatchProgress(generation.batchId);
    } catch (reason) {
      const message =
        reason instanceof Error
          ? reason.message
          : "Lỗi tạo ảnh không xác định.";
      const attempts = Number(queueJob.opts.attempts ?? 1);
      const finalFailure = queueJob.attemptsMade + 1 >= attempts;
      await this.prisma.generationJob
        .update({
          where: { id: queueJob.data.generationId },
          data: {
            status: finalFailure
              ? GenerationStatus.FAILED
              : GenerationStatus.QUEUED,
            error: message,
            ...(resetProviderTask ? { mediaId: null } : {}),
          },
        })
        .catch(() => undefined);
      await this.updateBatchProgress(queueJob.data.batchId).catch(
        () => undefined,
      );
      throw reason;
    }
  }

  /** Banner phải ra đúng khung ảnh mẫu; thiếu ảnh mẫu thì giữ nguyên ảnh thô. */
  private async fitBannerToTemplate(
    generation: NonNullable<
      Awaited<ReturnType<GenerationsProcessor["loadGeneration"]>>
    >,
    buffer: Buffer,
    check: { width: number; height: number },
  ) {
    const template = generation.campaign.assets.find(
      (asset) => asset.role === AssetRole.TEMPLATE,
    );
    if (!template)
      return { buffer, width: check.width, height: check.height, resized: false };
    return this.canvas.fitToTemplate(buffer, template.path);
  }

  /**
   * This is deliberately best-effort. A missing visual endpoint or an
   * unavailable template must never block a banner that can still be reviewed
   * by an operator.
   */
  private async inspectBannerLayout(
    generation: NonNullable<
      Awaited<ReturnType<GenerationsProcessor["loadGeneration"]>>
    >,
    candidate: Buffer,
    candidateMimeType: string,
  ) {
    const template = generation.campaign.assets.find(
      (asset) => asset.role === AssetRole.TEMPLATE,
    );
    if (!template) return undefined;
    try {
      const templateBuffer = await this.storage.read(template.path);
      return await this.layoutInspector.inspect(
        candidate,
        candidateMimeType,
        templateBuffer,
        template.mimeType,
      );
    } catch {
      return undefined;
    }
  }

  private withLayoutRetryInstructions(
    prompt: string,
    issues: BannerLayoutInspection["issues"],
  ) {
    {
      const instructions = {
        FRONT_SUBJECT_NOT_DOMINANT:
          "Make the front/right lab-coat figure the clearly larger, visually dominant subject (about 55-60% of the two-person composition).",
        REAR_SUBJECT_TOO_LARGE:
          "Keep the rear/left graduate clearly smaller: face and torso about 15-20% smaller than the foreground figure.",
        LEFT_RIGHT_OR_LAYERING_WRONG:
          "Restore the fixed depth order: lab coat is foreground/right and overlaps the graduate behind/left.",
        FRONT_ARMS_NOT_CROSSED:
          "The front/right lab-coat figure must face camera with both arms naturally crossed.",
        REAR_DIPLOMA_POSE_WRONG:
          "The rear/left graduate must raise exactly one official diploma overhead; the other arm hangs naturally.",
      } satisfies Record<BannerLayoutInspection["issues"][number], string>;
      const selected = issues.map((issue) => `- ${instructions[issue]}`);
      return `${LAYOUT_REPAIR_MARKER}

This is a composition repair, not a new design. A previous result failed the locked template geometry. Return exactly ONE repaired banner.

REFERENCE ORDER FOR THIS RETRY:
1. IMAGE 1 = LOCKED BANNER TEMPLATE. It is the immutable master for canvas ratio, empty space, foreground/background order, left/right placement, crop, pose, arm angle, overlap, scale and the bottom feathered fade.
2. IMAGE 2 = REAL STUDENT. It is the sole source of face, skin tone, hair, gender and body build for BOTH figures.
3. IMAGE 3 = OFFICIAL DIPLOMA. Copy it exactly, including Vietnamese text and artwork.
4. IMAGE 4 = OFFICIAL GOWN SET. Copy gown, stole, mortarboard and tassel exactly.

TASK: Start from IMAGE 1's locked composition and replace only its two people with two complete, natural versions of IMAGE 2. Never recompose, recrop, move, enlarge, shrink, rotate or redesign IMAGE 1. The front/right lab-coat person remains in front with both arms crossed. The rear/left graduate remains behind, smaller, and raises IMAGE 3 overhead while wearing IMAGE 4.

NON-NEGOTIABLE GEOMETRY:
- Match IMAGE 1's figure bounding boxes, head locations, shoulder lines, arm endpoints, overlap and negative space as closely as possible. Do not merely make a similar graduation poster.
- The front/right lab-coat figure is the larger focal subject, about 55-60% of the two-person composition. The rear/left graduate face and torso are about 15-20% smaller, never equal in size.
- Keep the front figure foreground/right and the graduate behind/left. Preserve the exact standing poses and visible crop from IMAGE 1.
- Each figure is one continuous body from IMAGE 2: natural neck, shoulders, hands and skin tone. Never paste IMAGE 2's head on IMAGE 1's body. Preserve the real face, skin undertone, hair, build and gender presentation; never invent skin marks.
- For a male student, use a natural male frame, buttoned white lab coat over collared shirt and tie, and a dress-shirt collar above the gown. For a female student, retain IMAGE 1's open lab coat and navy V-neck styling.
- Keep IMAGE 1's #FFFFDB background and exact short bottom feather fade. No transparency, new graphics, watermark or extra text.

FAILED LAYOUTS TO CORRECT:
${selected.join("\n")}

OUTPUT: one photorealistic PNG with IMAGE 1's exact dimensions and composition. No explanation.`;
    }
    const marker = "AUTOMATED LAYOUT CORRECTION — mandatory on retry:";
    const basePrompt = prompt.includes(marker)
      ? prompt.slice(0, prompt.indexOf(marker)).trimEnd()
      : prompt;
    const instructions = {
      FRONT_SUBJECT_NOT_DOMINANT:
        "Make the front/right lab-coat figure the clearly larger, visually dominant subject (about 55–60% of the two-person composition).",
      REAR_SUBJECT_TOO_LARGE:
        "Keep the rear/left graduate clearly smaller: face and torso about 15–20% smaller than the foreground lab-coat figure.",
      LEFT_RIGHT_OR_LAYERING_WRONG:
        "Restore the fixed depth order: the lab-coat figure is foreground/right and overlaps the graduate, who remains behind/left.",
      FRONT_ARMS_NOT_CROSSED:
        "The front/right lab-coat figure must stand facing camera with both arms naturally crossed across the chest.",
      REAR_DIPLOMA_POSE_WRONG:
        "The rear/left graduate must have exactly one raised arm holding the official diploma overhead; the other arm hangs naturally.",
    } satisfies Record<BannerLayoutInspection["issues"][number], string>;
    const selected = issues.map((issue) => `- ${instructions[issue]}`);
    return `${basePrompt}\n\n${marker}\n${selected.join("\n")}`;
  }

  private loadGeneration(id: string) {
    return this.prisma.generationJob.findUnique({
      where: { id },
      include: {
        campaign: {
          include: {
            assets: { where: { role: { in: CAMPAIGN_TEMPLATE_ROLES } } },
          },
        },
        student: {
          include: {
            assets: {
              where: {
                origin: AssetOrigin.UPLOADED,
                role: {
                  in: [
                    AssetRole.BLOUSE,
                    AssetRole.GRADUATION,
                    AssetRole.CASUAL,
                    AssetRole.UNCLASSIFIED,
                  ],
                },
              },
              orderBy: { createdAt: "asc" },
            },
          },
        },
        sourceAsset: true,
        batch: true,
      },
    });
  }

  /**
   * THỨ TỰ ẢNH LÀ MỘT PHẦN CỦA PROMPT — đổi thứ tự ở đây là làm sai prompt.
   *
   * Ghép áo (prompt "thay đồ"): Ảnh 1 = trang phục, Ảnh 2 = ảnh gốc của sinh viên.
   * Banner trực tiếp: ảnh 1 = ảnh gốc nhận diện sinh viên, ảnh 2 = mẫu lễ phục,
   * ảnh 3 = mẫu blouse, ảnh 4 = mẫu banner thành phẩm.
   */
  private requireReferences(
    generation: NonNullable<
      Awaited<ReturnType<GenerationsProcessor["loadGeneration"]>>
    >,
  ) {
    if (generation.slot !== JobSlot.BANNER) {
      if (!generation.sourceAsset)
        throw new Error("Thiếu ảnh nguồn để ghép áo.");
      const referenceRole = SLOT_REFERENCE_ROLE[generation.slot];
      const reference = generation.campaign.assets.find(
        (asset) => asset.role === referenceRole,
      );
      if (!reference)
        throw new Error(
          `Đợt tốt nghiệp chưa có ảnh mẫu ${referenceRole === AssetRole.BLOUSE_TEMPLATE ? "áo blouse" : "lễ phục"}.`,
        );
      return [reference, generation.sourceAsset];
    }
    const template = generation.campaign.assets.find(
      (asset) => asset.role === AssetRole.TEMPLATE,
    );
    const diplomaTemplate = generation.campaign.assets.find(
      (asset) => asset.role === AssetRole.DIPLOMA_TEMPLATE,
    );
    const graduationTemplate = generation.campaign.assets.find(
      (asset) => asset.role === AssetRole.GRADUATION_TEMPLATE,
    );
    const identityRolePriority = [
      AssetRole.GRADUATION,
      AssetRole.BLOUSE,
      AssetRole.CASUAL,
      AssetRole.UNCLASSIFIED,
    ];
    const identity = identityRolePriority
      .map((role) =>
        generation.student.assets.find((asset) => asset.role === role),
      )
      .find(Boolean);
    if (!identity || !template || !diplomaTemplate || !graduationTemplate)
      throw new Error(
        "Thiếu ảnh gốc sinh viên, mẫu bằng tốt nghiệp, mẫu lễ phục hoặc banner mẫu.",
      );
    // The banner prompt is template-led: its image order is
    // [locked layout, student identity, diploma, gown].
    return [template, identity, diplomaTemplate, graduationTemplate];
  }

  private async waitForResult(providerTaskId: string) {
    const provider = this.providers.get();
    const interval = Number(
      this.config.get("GENERATION_POLL_INTERVAL_MS", "5000"),
    );
    const configuredAttempts = Math.max(
      1,
      Number(this.config.get("GENERATION_POLL_MAX_ATTEMPTS", "120")),
    );
    const taskTimeoutMs = Math.max(
      interval,
      Number(this.config.get("GENERATION_TASK_TIMEOUT_MS", "120000")),
    );
    const maxAttempts = Math.min(
      configuredAttempts,
      Math.max(1, Math.ceil(taskTimeoutMs / interval)),
    );
    for (let index = 0; index < maxAttempts; index += 1) {
      const result = await provider.checkTask(providerTaskId);
      if (result.status === "success") return result.imageUrl;
      if (result.status === "failed")
        throw new ProviderTaskFailedError(result.error);
      await new Promise((resolve) => setTimeout(resolve, interval));
    }
    throw new Error("API tạo ảnh quá thời gian chờ.");
  }

  private async markProcessing(batchId: string, campaignId: string) {
    await this.prisma.$transaction([
      this.prisma.generationBatch.update({
        where: { id: batchId },
        data: { status: BatchStatus.PROCESSING },
      }),
      this.prisma.campaign.update({
        where: { id: campaignId },
        data: { status: CampaignStatus.PROCESSING },
      }),
    ]);
  }

  private async updateBatchProgress(batchId: string) {
    const [batch, completedJobs, failedJobs] = await this.prisma.$transaction([
      this.prisma.generationBatch.findUnique({
        where: { id: batchId },
        select: { totalJobs: true },
      }),
      this.prisma.generationJob.count({
        where: {
          batchId,
          status: {
            in: [
              GenerationStatus.REVIEW_REQUIRED,
              GenerationStatus.SUSPICIOUS,
              GenerationStatus.APPROVED,
              GenerationStatus.REJECTED,
              GenerationStatus.CUTOUT_PROCESSING,
            ],
          },
        },
      }),
      this.prisma.generationJob.count({
        where: { batchId, status: GenerationStatus.FAILED },
      }),
    ]);
    if (!batch) return;
    const done = completedJobs + failedJobs >= batch.totalJobs;
    // Chỉ cần còn một job lỗi thì lô ở FAILED. Ảnh đã thành công vẫn được giữ và
    // có thể duyệt; lần thử lại chỉ enqueue phần lỗi nên không tạo trùng ảnh.
    await this.prisma.generationBatch.update({
      where: { id: batchId },
      data: {
        completedJobs,
        failedJobs,
        status: done && failedJobs > 0
          ? BatchStatus.FAILED
          : done
            ? BatchStatus.COMPLETED
            : BatchStatus.PROCESSING,
      },
    });
  }

  private nextStatusAfterGeneration(
    isOutfit: boolean,
    photoEditPreference: string | null | undefined,
    needsDetailedReview?: boolean,
  ) {
    if (
      isOutfit &&
      this.cutout.enabled() &&
      this.cutout.needsCutout(photoEditPreference)
    ) {
      return GenerationStatus.CUTOUT_PROCESSING;
    }
    if (needsDetailedReview) return GenerationStatus.SUSPICIOUS;
    return GenerationStatus.REVIEW_REQUIRED;
  }

  private async enqueueCutout(generationId: string, batchId: string) {
    const jobId = `cutout-${generationId}`;
    const existing = await this.cutoutQueue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (["active", "waiting", "delayed", "prioritized"].includes(state))
        return;
      if (state === "failed" || state === "completed") await existing.remove();
    }
    await this.cutoutQueue.add(
      "cutout",
      { generationId, batchId },
      {
        jobId,
        priority: 1,
        lifo: true,
        attempts: 2,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: 100,
        removeOnFail: 200,
      },
    );
  }
}
