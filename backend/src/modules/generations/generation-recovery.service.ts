import { GenerationStatus } from "@prisma/client";
import { InjectQueue } from "@nestjs/bullmq";
import { Inject, Injectable, OnApplicationBootstrap } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Queue } from "bullmq";
import { PrismaService } from "../../common/prisma.service";
import { AuditService } from "../audit/audit.service";

/**
 * Reconciles the durable database state with BullMQ after a backend/worker
 * restart. A provider task id is intentionally retained, so recovery resumes
 * polling/downloading the same provider task instead of spending a new run.
 */
@Injectable()
export class GenerationRecoveryService implements OnApplicationBootstrap {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConfigService) private readonly config: ConfigService,
    @InjectQueue("image-generation") private readonly queue: Queue,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  onApplicationBootstrap() {
    const delay = Math.max(
      1_000,
      Number(this.config.get("GENERATION_RECOVERY_DELAY_MS", "5000")),
    );
    setTimeout(() => void this.recover().catch(() => undefined), delay);
  }

  async recover(options: { includeFailed?: boolean; campaignId?: string } = {}) {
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
      select: { id: true, batchId: true, status: true },
      take: 10_000,
    });
    let requeued = 0;
    const affectedBatchIds = new Set<string>();
    for (const job of jobs) {
      const queueId = `generation-${job.id}`;
      const existing = await this.queue.getJob(queueId);
      const state = existing ? await existing.getState() : null;
      if (state && ["active", "waiting", "delayed", "prioritized"].includes(state))
        continue;
      if (state === "failed" || state === "completed") await existing?.remove();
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
      await this.prisma.generationBatch.updateMany({
        where: { id: { in: [...affectedBatchIds] } },
        data: { status: "QUEUED" },
      });
    }
    if (requeued)
      await this.audit.write("system", "generation.recover", "generation_job", "startup", {
        requeued,
      });
    return { scanned: jobs.length, requeued };
  }

  private queueOptions(jobId: string) {
    return {
      jobId,
      attempts: Math.max(1, Number(this.config.get("GENERATION_MAX_RETRIES", "3"))),
      backoff: { type: "exponential" as const, delay: 5000 },
      priority: 4,
      removeOnComplete: 1000,
      removeOnFail: 2000,
    };
  }
}
