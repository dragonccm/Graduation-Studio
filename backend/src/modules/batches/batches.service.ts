import {
  AssetRole,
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
import {
  BANNER_TEMPLATE_ROLES,
  buildDirectBannerPrompt,
} from "../outfits/outfit.types";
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

  startAll(campaignId: string, kind: BatchKind = BatchKind.BANNER) {
    return this.locks.run(
      campaignId,
      `batches.start-all:${kind}`,
      "Đang có người bấm chạy các lô của đợt này. Chờ xong rồi thử lại.",
      () => this.startAllLocked(campaignId, kind),
    );
  }

  private async prepareLocked(campaignId: string) {
    const campaign = await this.batches.findCampaign(campaignId);
    if (!campaign)
      throw new NotFoundException("Không tìm thấy đợt tốt nghiệp.");
    const requiredTemplates = BANNER_TEMPLATE_ROLES;
    const missingTemplates = requiredTemplates.filter(
      (role) => !campaign.assets.some((asset) => asset.role === role),
    );
    if (missingTemplates.length)
      throw new BadRequestException(
        "Đợt tốt nghiệp phải có đủ banner mẫu, mẫu bằng tốt nghiệp và mẫu lễ phục trước khi tạo banner trực tiếp.",
      );
    // Không chặn khi đã có lô: findEligibleStudents chỉ trả người CHƯA có job
    // banner, nên chia lô nhiều lần chỉ thêm người mới, không tạo trùng.
    const students = await this.batches.findEligibleStudents(campaignId);
    const consented = await this.batches.countConsented(campaignId);
    if (!students.length)
      throw new BadRequestException(
        consented
          ? `Chưa có sinh viên mới nào có ảnh gốc để tạo banner. ${consented.toLocaleString("vi-VN")} hồ sơ có thể đã có lô banner hoặc chưa tải được ảnh.`
          : "Chưa có sinh viên nào được xác nhận đồng thuận.",
      );
    const maxSize = Math.min(
      200,
      Math.max(1, Number(this.config.get("BATCH_MAX_SIZE", "200"))),
    );
    const batchOffset = await this.batches.countExisting(campaignId);
    const groups = Array.from(
      { length: Math.ceil(students.length / maxSize) },
      (_, index) => ({
        name: `Lô ${batchOffset + index + 1}`,
        studentIds: students
          .slice(index * maxSize, (index + 1) * maxSize)
          .map((item) => item.id),
      }),
    );
    const created = await this.batches.create(
      campaignId,
      buildDirectBannerPrompt(campaign.prompt),
      groups,
    );
    await this.audit.write(
      "system",
      "batches.prepare",
      "campaign",
      campaignId,
      {
        batches: created.length,
        students: students.length,
        skipped: consented - students.length,
        maxSize,
      },
    );
    return this.batches.list(campaignId);
  }

  /** Trạng thái đã chốt của một ảnh: đã có kết quả để người duyệt xem. */
  private static readonly SETTLED: GenerationStatus[] = [
    GenerationStatus.REVIEW_REQUIRED,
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
  async list(campaignId: string, kind: BatchKind = BatchKind.BANNER) {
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
        const pendingJobs = Math.max(
          0,
          batch.totalJobs - completedJobs - failedJobs,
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
          status !== batch.status
        )
          await this.batches.syncCounters(batch.id, {
            completedJobs,
            failedJobs,
            status,
          });
        return { ...batch, completedJobs, failedJobs, pendingJobs, status };
      }),
    );
  }

  /** Đồng bộ hồ sơ mới vào lô banner đang chạy và enqueue ngay lập tức. */
  private async syncNewStudentsIntoRunningBatchesLocked(campaignId: string) {
    const campaign = await this.batches.findCampaign(campaignId);
    if (!campaign) throw new NotFoundException("Không tìm thấy đợt tốt nghiệp.");
    const missingTemplates = BANNER_TEMPLATE_ROLES.filter(
      (role) => !campaign.assets.some((asset) => asset.role === role),
    );
    if (missingTemplates.length)
      throw new BadRequestException("Đợt chưa đủ ảnh mẫu để tạo banner.");
    const initialScope = await this.batches.findNewEligibleStudentsInRunningBatchScope(
      campaignId,
    );
    if (!initialScope.batchId)
      return {
        added: 0,
        batches: 0,
        batchIds: [] as string[],
        reason: "Không có lô banner đang chạy để lấy phạm vi lọc.",
      };
    // Fetch fresh API records using exactly the running batch's major scope.
    // importExternal is idempotent: it only imports student codes not yet in
    // this campaign, then downloads their source photos while signed URLs are fresh.
    let imported = 0;
    try {
      const result = await this.students.importExternal(campaignId, {
        majors: initialScope.majorKeys,
      });
      imported = result.count;
    } catch (error) {
      if (
        !(error instanceof BadRequestException) ||
        !error.message.includes("đều đã được nhập")
      )
        throw error;
    }
    const scoped = await this.batches.findNewEligibleStudentsInRunningBatchScope(
      campaignId,
    );
    if (!scoped.batchId)
      return {
        added: 0,
        batches: 0,
        batchIds: [] as string[],
        imported,
        reason: "Lô đang chạy đã kết thúc trước khi hoàn tất đồng bộ.",
      };
    if (!scoped.students.length)
      return {
        added: 0,
        batches: 0,
        batchIds: [] as string[],
        reason: "Chưa có sinh viên mới phù hợp với phạm vi lọc của lô đang chạy.",
      };
    const maxSize = Math.min(
      200,
      Math.max(1, Number(this.config.get("BATCH_MAX_SIZE", "200"))),
    );
    const appended = await this.batches.appendNewBannerJobsToRunningBatches(
      campaignId,
      scoped.batchId,
      scoped.students.map((student) => student.id),
      buildDirectBannerPrompt(campaign.prompt),
      maxSize,
    );
    const jobEntries = appended.flatMap((batch) =>
      batch.jobIds.map((generationId) => ({ generationId, batchId: batch.id })),
    );
    const attempts = Number(this.config.get("GENERATION_MAX_RETRIES", "3"));
    await this.queue.addBulk(
      jobEntries.map((job) => ({
        name: "generate-banner",
        data: job,
        opts: {
          jobId: `generation-${job.generationId}`,
          attempts,
          backoff: { type: "exponential", delay: 5000 },
          priority: 5,
          removeOnComplete: 1000,
          removeOnFail: 2000,
        },
      })),
    );
    await this.audit.write("operator", "batches.sync_new_students", "campaign", campaignId, {
      students: jobEntries.length,
      batchIds: appended.map((batch) => batch.id),
      maxSize,
    });
    return {
      added: jobEntries.length,
      batches: appended.length,
      batchIds: appended.map((batch) => batch.id),
      imported,
    };
  }

  /**
   * Tạo và chạy banner cho MỘT sinh viên ngay khi họ đủ hai ảnh — gọi từ
   * ReviewsService sau khi ảnh ghép được duyệt đạt. Đây là mắt xích "từng
   * người một": không đợi cả lô ghép áo xong mới tạo banner.
   *
   * An toàn khi gọi thừa: sinh viên chưa đủ ảnh, đã có banner, hoặc đợt chưa có
   * ảnh mẫu thì trả `queued: false` kèm lý do, không ném lỗi — việc duyệt ảnh
   * ghép đã thành công rồi, không được đổ vỡ vì bước sau.
   */
  async enqueueBannerForStudent(
    campaignId: string,
    studentId: string,
    actor: string,
  ) {
    const campaign = await this.batches.findCampaign(campaignId);
    const hasAllTemplates = BANNER_TEMPLATE_ROLES.every((role) =>
      campaign?.assets.some((asset) => asset.role === role),
    );
    if (!campaign || !hasAllTemplates)
      return {
        queued: false as const,
        reason: "Đợt chưa đủ banner mẫu, mẫu bằng tốt nghiệp và mẫu lễ phục.",
      };
    const student = await this.batches.findBannerReadyStudent(
      campaignId,
      studentId,
    );
    if (!student)
      return {
        queued: false as const,
        reason: "Sinh viên chưa có ảnh gốc hoặc đã có banner.",
      };
    const maxSize = Math.min(
      200,
      Math.max(1, Number(this.config.get("BATCH_MAX_SIZE", "200"))),
    );
    const job = await this.batches.createBannerJobForStudent(
      campaignId,
      studentId,
      buildDirectBannerPrompt(campaign.prompt),
      maxSize,
      "Lô banner tự động",
    );
    if (!job)
      return { queued: false as const, reason: "Sinh viên đã có banner." };
    const attempts = Number(this.config.get("GENERATION_MAX_RETRIES", "3"));
    await this.queue.add(
      "generate-banner",
      { generationId: job.id, batchId: job.batchId },
      {
        jobId: `generation-${job.id}`,
        attempts,
        backoff: { type: "exponential", delay: 5000 },
        // Ưu tiên giữa regenerate (1) và lô mới (5): người đang hoàn thiện được
        // xử lý trước lô mới, đúng tinh thần hai mức ưu tiên ở mục 6 plan.
        priority: 3,
        // Trễ ngắn để còn tạm dừng được lô trước khi worker cầm job (và để
        // smoke test hủy job kịp, không đốt lượt tạo ảnh thật).
        delay: Math.max(
          0,
          Number(this.config.get("BANNER_AUTOSTART_DELAY_MS", "5000")),
        ),
        removeOnComplete: 1000,
        removeOnFail: 2000,
      },
    );
    await this.audit.write(actor, "batch.auto_banner", "generation_job", job.id, {
      studentId,
      studentCode: student.studentCode,
      batchId: job.batchId,
    });
    return { queued: true as const, jobId: job.id, batchId: job.batchId };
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
    await this.queue.addBulk(
      jobs.map((job) => ({
        name: "generate-banner",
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

  private async startAllLocked(campaignId: string, kind: BatchKind = BatchKind.BANNER) {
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
