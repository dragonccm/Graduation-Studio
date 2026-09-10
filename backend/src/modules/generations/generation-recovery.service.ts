import { GenerationStatus } from "@prisma/client";
import { InjectQueue } from "@nestjs/bullmq";
import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Queue } from "bullmq";
import { PrismaService } from "../../common/prisma.service";
import { AuditService } from "../audit/audit.service";

/**
 * Khôi phục hàng đợi tạo ảnh:
 * - Một lần sau khi backend khởi động
 * - Định kỳ khi ImageFX/provider sống lại (không cần bấm nút)
 *
 * Giữ mediaId cũ khi có thể, để poll tiếp task provider thay vì đốt lượt tạo mới.
 */
@Injectable()
export class GenerationRecoveryService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(GenerationRecoveryService.name);
  private timer?: ReturnType<typeof setInterval>;
  private running = false;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConfigService) private readonly config: ConfigService,
    @InjectQueue("image-generation") private readonly queue: Queue,
    @InjectQueue("cutout") private readonly cutoutQueue: Queue,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  onApplicationBootstrap() {
    const delay = Math.max(
      1_000,
      Number(this.config.get("GENERATION_RECOVERY_DELAY_MS", "5000")),
    );
    setTimeout(() => void this.safeRecover("startup"), delay);

    const intervalMs = Number(
      this.config.get("GENERATION_AUTO_RECOVER_MS", "120000"),
    );
    // 0 = tắt vòng lặp định kỳ; vẫn còn recover lúc startup + nút thủ công.
    if (intervalMs > 0) {
      const period = Math.max(30_000, intervalMs);
      this.timer = setInterval(
        () => void this.safeRecover("interval"),
        period,
      );
      this.timer.unref?.();
      this.logger.log(
        `Tự khôi phục hàng đợi mỗi ${Math.round(period / 1000)}s khi provider sẵn sàng.`,
      );
    }
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async safeRecover(reason: string) {
    if (this.running) return;
    this.running = true;
    try {
      const result = await this.recover({
        includeFailed: true,
        requireProvider: reason === "interval",
      });
      const cutout = await this.recoverCutout();
      const totalRequeued = result.requeued + cutout.requeued;
      if (totalRequeued > 0) {
        this.logger.log(
          `Khôi phục (${reason}): quét ${result.scanned + cutout.scanned}, đẩy lại ${totalRequeued}.`,
        );
      } else if (result.skippedProviderDown) {
        this.logger.debug(
          `Bỏ qua khôi phục định kỳ: ImageFX/provider chưa phản hồi.`,
        );
      }
    } catch (error) {
      const detail =
        error instanceof Error
          ? error.message || error.name || String(error)
          : String(error);
      this.logger.warn(`Khôi phục (${reason}) lỗi: ${detail || "(empty)"}`);
    } finally {
      this.running = false;
    }
  }

  async recover(
    options: {
      includeFailed?: boolean;
      campaignId?: string;
      /** Chỉ dùng cho vòng lặp: không đẩy job khi provider đang chết. */
      requireProvider?: boolean;
    } = {},
  ) {
    if (options.requireProvider && !(await this.providerReachable())) {
      return { scanned: 0, requeued: 0, skippedProviderDown: true };
    }

    const staleBefore = new Date(
      Date.now() -
        Math.max(
          30_000,
          Number(this.config.get("GENERATION_STALE_AFTER_MS", "90000")),
        ),
    );
    const jobs = await this.prisma.generationJob.findMany({
      where: {
        ...(options.campaignId ? { campaignId: options.campaignId } : {}),
        OR: [
          { status: GenerationStatus.QUEUED },
          // Job đã prepare nhưng chưa vào queue / bị pause về DRAFT, kèm lỗi provider.
          {
            status: GenerationStatus.DRAFT,
            error: { not: null },
          },
          {
            status: {
              in: [
                GenerationStatus.CREATING,
                GenerationStatus.PENDING,
                GenerationStatus.DOWNLOADING,
                GenerationStatus.AUTO_CHECK,
              ],
            },
            updatedAt: { lt: staleBefore },
          },
          ...(options.includeFailed
            ? [{ status: GenerationStatus.FAILED }]
            : [{ status: GenerationStatus.FAILED, mediaId: { not: null } }]),
        ],
      },
      select: { id: true, batchId: true, status: true, updatedAt: true },
      take: 10_000,
    });
    let requeued = 0;
    const affectedBatchIds = new Set<string>();
    for (const job of jobs) {
      const queueId = `generation-${job.id}`;
      const existing = await this.queue.getJob(queueId);
      const state = existing ? await existing.getState() : null;
      const forceRequeue =
        job.status === GenerationStatus.FAILED ||
        (job.status !== GenerationStatus.QUEUED && job.updatedAt < staleBefore);
      if (
        state &&
        !forceRequeue &&
        ["active", "waiting", "delayed", "prioritized"].includes(state)
      ) {
        continue;
      }
      if (existing) await existing.remove().catch(() => undefined);
      if (job.status !== GenerationStatus.QUEUED) {
        await this.prisma.generationJob.update({
          where: { id: job.id },
          data: {
            status: GenerationStatus.QUEUED,
          },
        });
      }
      await this.queue.add(
        "generate-recovered",
        { generationId: job.id, batchId: job.batchId },
        this.queueOptions(queueId),
      );
      affectedBatchIds.add(job.batchId);
      requeued += 1;
    }
    if (affectedBatchIds.size) {
      for (const batchId of affectedBatchIds) {
        const [completedJobs, failedJobs] = await Promise.all([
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
        await this.prisma.generationBatch.update({
          where: { id: batchId },
          data: {
            status: "PROCESSING",
            completedJobs,
            failedJobs,
          },
        });
      }
    }
    if (requeued)
      await this.audit.write(
        "system",
        "generation.recover",
        "generation_job",
        "startup",
        { requeued, mode: options.requireProvider ? "auto" : "manual" },
      );
    return { scanned: jobs.length, requeued, skippedProviderDown: false };
  }

  private async recoverCutout() {
    const staleBefore = new Date(
      Date.now() -
        Math.max(
          30_000,
          Number(this.config.get("GENERATION_STALE_AFTER_MS", "90000")),
        ),
    );
    const jobs = await this.prisma.generationJob.findMany({
      where: {
        status: GenerationStatus.CUTOUT_PROCESSING,
        updatedAt: { lt: staleBefore },
      },
      select: { id: true, batchId: true },
      take: 500,
    });
    let requeued = 0;
    for (const job of jobs) {
      const queueId = `cutout-${job.id}`;
      const existing = await this.cutoutQueue.getJob(queueId);
      const state = existing ? await existing.getState() : null;
      if (
        state &&
        ["active", "waiting", "delayed", "prioritized"].includes(state)
      )
        continue;
      if (state === "failed" || state === "completed") await existing?.remove();
      await this.cutoutQueue.add(
        "cutout-recovered",
        { generationId: job.id, batchId: job.batchId },
        {
          jobId: queueId,
          attempts: 2,
          backoff: { type: "exponential", delay: 5000 },
          removeOnComplete: 100,
          removeOnFail: 200,
        },
      );
      requeued += 1;
    }
    return { scanned: jobs.length, requeued };
  }

  /** Provider còn sống nếu trả HTTP trong hạn (kể cả 4xx). Timeout/mạng = chết. */
  private async providerReachable() {
    const provider = this.config
      .get<string>("GENERATION_PROVIDER", "imagefx")
      .trim()
      .toLowerCase();
    if (provider !== "imagefx" && provider !== "fallback") return true;
    const base = (
      this.config.get<string>("IMAGEFX_API_URL") || "http://localhost:3069"
    ).replace(/\/$/, "");
    const apiKey = this.config.get<string>("API_KEY")?.trim();
    const headers = apiKey ? { "X-Api-Key": apiKey } : undefined;
    // ImageFX expose /healthz (không có /api/health). Thử lần lượt để tránh false-down.
    for (const path of ["/healthz", "/"]) {
      try {
        const response = await fetch(`${base}${path}`, {
          headers,
          signal: AbortSignal.timeout(5_000),
        });
        if (response.status > 0) return true;
      } catch {
        // thử path tiếp theo
      }
    }
    return false;
  }

  private queueOptions(jobId: string) {
    return {
      jobId,
      attempts: Math.max(
        1,
        Number(this.config.get("GENERATION_MAX_RETRIES", "3")),
      ),
      backoff: { type: "exponential" as const, delay: 5000 },
      priority: 4,
      removeOnComplete: 1000,
      removeOnFail: 2000,
    };
  }
}
