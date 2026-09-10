import {
  BatchKind,
  BatchStatus,
  GenerationStatus,
} from "@prisma/client";
import { InjectQueue } from "@nestjs/bullmq";
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Queue } from "bullmq";
import { CampaignLockService } from "../../common/campaign-lock.service";
import { AuditService } from "../audit/audit.service";
import { buildDirectBannerPrompt } from "../outfits/outfit.types";
import { BatchesRepository } from "./batches.repository";
import { StudentsService } from "../students/students.service";

@Injectable()
export class BatchesService {
  constructor(
    @Inject(BatchesRepository) private readonly batches: BatchesRepository,
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(AuditService) private readonly audit: AuditService,
    @InjectQueue("image-generation") private readonly queue: Queue,
    @Inject(StudentsService) private readonly students: StudentsService,
    @Inject(CampaignLockService) private readonly locks: CampaignLockService,
  ) {}

  /** Chia lô là thao tác đọc-rồi-ghi: hai người bấm cùng lúc sẽ tạo lô trùng. */
  prepare(campaignId: string) {
    return this.locks.run(
      campaignId,
      "batches.prepare",
      "Đang có người chia lô cho đợt này. Chờ xong rồi thử lại.",
      () => this.prepareLocked(campaignId),
    );
  }

  syncNewStudentsIntoRunningBatches(campaignId: string) {
    return this.locks.run(
      campaignId,
      "batches.sync-new",
      "Đang có người nạp thêm sinh viên vào lô banner. Chờ xong rồi thử lại.",
      () => this.syncNewStudentsIntoRunningBatchesLocked(campaignId),
    );
  }

  startAll(campaignId: string, kind: BatchKind = BatchKind.OUTFIT) {
    return this.locks.run(
      campaignId,
      `batches.start-all:${kind}`,
      "Đang có người bấm chạy các lô của đợt này. Chờ xong rồi thử lại.",
      () => this.startAllLocked(campaignId, kind),
    );
  }

  private async prepareLocked(_campaignId: string) {
    throw new BadRequestException(
      "Luồng banner đã ngừng dùng. Hãy tạo ảnh qua Composer lễ phục.",
    );
  }

  /** Trạng thái đã chốt của một ảnh: đã có kết quả để người duyệt xem. */
  private static readonly SETTLED: GenerationStatus[] = [
    GenerationStatus.REVIEW_REQUIRED,
    GenerationStatus.CUTOUT_PROCESSING,
    GenerationStatus.SUSPICIOUS,
    GenerationStatus.APPROVED,
    GenerationStatus.REJECTED,
  ];

  /**
   * Tiến độ luôn đếm lại từ bảng job. Cột completedJobs/failedJobs chỉ được
   * worker cập nhật nên sẽ lệch khi ảnh bị mở lại hoặc reset để tạo lần nữa —
   * đúng lúc đó bảng theo dõi báo "lỗi hệ thống" cho ảnh đang chờ. Phát hiện
   * lệch thì ghi lại luôn để các màn khác cũng thấy số đúng.
   */
  async list(campaignId: string, kind: BatchKind = BatchKind.OUTFIT) {
    const batches = await this.batches.list(campaignId, kind);
    if (!batches.length) return batches;
    const rows = await this.batches.countJobStatuses(batches.map((b) => b.id));
    return Promise.all(
      batches.map(async (batch) => {
        const mine = rows.filter((row) => row.batchId === batch.id);
        const sum = (statuses: GenerationStatus[]) =>
          mine
            .filter((row) => statuses.includes(row.status))
            .reduce((total, row) => total + row._count._all, 0);
        const completedJobs = sum(BatchesService.SETTLED);
        const failedJobs = sum([GenerationStatus.FAILED]);
        const actualTotal = (batch as any)._count?.jobs ?? batch.totalJobs;
        const pendingJobs = Math.max(
          0,
          actualTotal - completedJobs - failedJobs,
        );
        // Lô tạm dừng do người vận hành quyết định, không suy lại từ số job.
        const status =
          batch.status === BatchStatus.PAUSED
            ? batch.status
            : pendingJobs > 0
              ? batch.status === BatchStatus.COMPLETED ||
                batch.status === BatchStatus.FAILED
                ? BatchStatus.PROCESSING
                : batch.status
              : failedJobs > 0
                ? BatchStatus.FAILED
                : BatchStatus.COMPLETED;
        if (
          completedJobs !== batch.completedJobs ||
          failedJobs !== batch.failedJobs ||
          batch.totalJobs !== actualTotal ||
          status !== batch.status
        )
          await this.batches.syncCounters(batch.id, {
            completedJobs,
            failedJobs,
            totalJobs: actualTotal,
            status,
          });
        return { ...batch, totalJobs: actualTotal, completedJobs, failedJobs, pendingJobs, status };
      }),
    );
  }

  /** Đồng bộ hồ sơ mới vào lô banner — đã tắt vì chỉ còn luồng lễ phục. */
  private async syncNewStudentsIntoRunningBatchesLocked(_campaignId: string) {
    throw new BadRequestException(
      "Luồng banner đã ngừng dùng. Hãy dùng Nạp thêm từ API trên Composer lễ phục.",
    );
  }

  /** Tự tạo banner sau khi duyệt ảnh ghép — đã tắt. */
  async enqueueBannerForStudent(
    _campaignId: string,
    _studentId: string,
    _actor: string,
  ) {
    return {
      queued: false as const,
      reason: "Luồng banner đã ngừng dùng.",
    };
  }

  async start(id: string) {
    const batch = await this.batches.findById(id);
    if (!batch) throw new NotFoundException("Không tìm thấy lô tạo ảnh.");
    const queueableStatuses = new Set<GenerationStatus>([
      GenerationStatus.DRAFT,
      GenerationStatus.FAILED,
      GenerationStatus.QUEUED,
    ]);
    const jobs = batch.jobs.filter((job) => queueableStatuses.has(job.status));
    if (!jobs.length)
      throw new BadRequestException("Lô này không còn ảnh nào có thể tạo lại.");
    if (batch.kind === BatchKind.BANNER)
      await this.batches.updateJobPrompts(
        jobs.map((job) => job.id),
        buildDirectBannerPrompt(batch.campaign.prompt),
      );
    const failedJobs = jobs.filter((job) => job.status === GenerationStatus.FAILED);
    // BullMQ giữ lại bản ghi của cả job đã xong (completed) lẫn job lỗi (failed).
    // Nếu không xóa bản ghi cũ cùng jobId thì addBulk trả về job cũ và worker
    // KHÔNG chạy lại — ảnh nằm mãi ở QUEUED mà tiến độ không bao giờ nhúc nhích.
    // Ảnh mở lại để tạo lần nữa rơi đúng vào trường hợp "completed" này.
    // Chỉ bỏ qua job đang chờ/đang chạy để không cắt ngang việc đang diễn ra.
    for (const job of jobs) {
      const previous = await this.queue.getJob(`generation-${job.id}`);
      if (!previous) continue;
      const state = await previous.getState();
      if (state === "completed" || state === "failed") await previous.remove();
    }
    if (failedJobs.length)
      await this.batches.resetFailedJobsForRetry(
        failedJobs.map((job) => job.id),
      );
    const attempts = Number(this.config.get("GENERATION_MAX_RETRIES", "3"));
    const jobName =
      batch.kind === BatchKind.OUTFIT ? "generate-outfit" : "generate-banner";
    await this.queue.addBulk(
      jobs.map((job) => ({
        name: jobName,
        data: { generationId: job.id, batchId: batch.id },
        opts: {
          jobId: `generation-${job.id}`,
          attempts,
          backoff: { type: "exponential", delay: 5000 },
          priority: 5,
          removeOnComplete: 1000,
          removeOnFail: 2000,
        },
      })),
    );
    await this.batches.updateJobs(
      jobs
        .filter((job) => job.status !== GenerationStatus.FAILED)
        .map((job) => job.id),
      GenerationStatus.QUEUED,
    );
    await this.batches.updateStatus(id, BatchStatus.QUEUED);
    await this.audit.write("operator", "batch.start", "generation_batch", id, {
      jobs: jobs.length,
    });
    return { id, status: BatchStatus.QUEUED, queuedJobs: jobs.length };
  }

  private async startAllLocked(campaignId: string, kind: BatchKind = BatchKind.OUTFIT) {
    const batches = await this.batches.findReadyBatches(campaignId, kind);
    const results = [];
    for (const batch of batches) results.push(await this.start(batch.id));
    return {
      batches: results.length,
      queuedJobs: results.reduce((sum, item) => sum + item.queuedJobs, 0),
    };
  }

  async pause(id: string) {
    const batch = await this.batches.findById(id);
    if (!batch) throw new NotFoundException("Không tìm thấy lô tạo ảnh.");
    const resetIds: string[] = [];
    for (const generation of batch.jobs) {
      const queueJob = await this.queue.getJob(`generation-${generation.id}`);
      if (
        queueJob &&
        ["waiting", "delayed", "prioritized"].includes(
          await queueJob.getState(),
        )
      ) {
        await queueJob.remove();
        resetIds.push(generation.id);
      }
    }
    if (resetIds.length)
      await this.batches.updateJobs(resetIds, GenerationStatus.DRAFT);
    await this.batches.updateStatus(id, BatchStatus.PAUSED);
    await this.audit.write("operator", "batch.pause", "generation_batch", id, {
      removedWaitingJobs: resetIds.length,
    });
    return {
      id,
      status: BatchStatus.PAUSED,
      removedWaitingJobs: resetIds.length,
    };
  }

  resume(id: string) {
    return this.start(id);
  }
}
