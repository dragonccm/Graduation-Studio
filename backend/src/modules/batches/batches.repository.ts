import {
  AssetOrigin,
  AssetRole,
  BatchKind,
  BatchStatus,
  GenerationStatus,
  JobSlot,
  Prisma,
} from "@prisma/client";
import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../common/prisma.service";

@Injectable()
export class BatchesRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  findCampaign(campaignId: string) {
    return this.prisma.campaign.findUnique({
      where: { id: campaignId },
      include: {
        assets: {
          where: {
            role: {
              in: [
                AssetRole.TEMPLATE,
                AssetRole.DIPLOMA_TEMPLATE,
                AssetRole.BLOUSE_TEMPLATE,
                AssetRole.GRADUATION_TEMPLATE,
              ],
            },
          },
        },
      },
    });
  }

  /** Chỉ đếm lô banner: lô ghép áo của cùng đợt không được coi là "đã chia lô". */
  countExisting(campaignId: string) {
    return this.prisma.generationBatch.count({
      where: { campaignId, kind: BatchKind.BANNER },
    });
  }

  /** Banner trực tiếp chỉ cần một ảnh gốc do sinh viên tải lên; hai bộ trang phục
   * lấy từ ảnh mẫu cấp đợt. Không dùng ảnh SYNTHESIZED để mặt không đi qua AI hai lần. */
  findEligibleStudents(campaignId: string) {
    return this.prisma.student.findMany({
      where: {
        campaignId,
        consentConfirmedAt: { not: null },
        assets: {
          some: {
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
        },
        jobs: { none: { slot: JobSlot.BANNER } },
      },
      orderBy: [{ className: "asc" }, { studentCode: "asc" }],
      select: { id: true, className: true, major: true },
    });
  }

  /**
   * The sync action must retain the same major scope as the running batch,
   * rather than silently enqueueing every newly imported student in a campaign.
   */
  async findNewEligibleStudentsInRunningBatchScope(campaignId: string) {
    const batch = await this.prisma.generationBatch.findFirst({
      where: {
        campaignId,
        kind: BatchKind.BANNER,
        status: {
          in: [
            BatchStatus.QUEUED,
            BatchStatus.PROCESSING,
            // A batch can finish while fresh source photos are downloading.
            // Keep its scope available so the newly imported students can
            // still join that same batch if it has capacity.
            BatchStatus.COMPLETED,
          ],
        },
      },
      orderBy: { updatedAt: "desc" },
      include: { jobs: { select: { student: { select: { major: true } } } } },
    });
    if (!batch)
      return {
        batchId: null,
        majorKeys: [] as string[],
        students: [] as Array<{ id: string; className: string | null }>,
      };
    const scope = new Set(
      batch.jobs.map((job) => this.majorScopeKey(job.student.major)),
    );
    const candidates = await this.findEligibleStudents(campaignId);
    return {
      batchId: batch.id,
      majorKeys: [...scope],
      students: candidates.filter((student) => scope.has(this.majorScopeKey(student.major))),
    };
  }

  /** Sinh viên có đồng thuận nhưng chưa đủ hai ảnh: phải báo được, không loại âm thầm. */
  countConsented(campaignId: string) {
    return this.prisma.student.count({
      where: { campaignId, consentConfirmedAt: { not: null } },
    });
  }

  /** Một sinh viên cụ thể đã có ảnh gốc, đồng thuận và chưa có job banner. */
  findBannerReadyStudent(campaignId: string, studentId: string) {
    return this.prisma.student.findFirst({
      where: {
        id: studentId,
        campaignId,
        consentConfirmedAt: { not: null },
        assets: {
          some: {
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
        },
        jobs: { none: { slot: JobSlot.BANNER } },
      },
      select: { id: true, studentCode: true },
    });
  }

  /**
   * Tạo job banner cho MỘT sinh viên, dồn vào lô tự động đang còn chỗ (tạo lô
   * mới khi đầy). Kiểm tra "chưa có job banner" nằm cùng transaction với việc
   * tạo, để hai lượt duyệt gần nhau của cùng một sinh viên (đồ thường có hai
   * ảnh ghép) không tạo trùng banner.
   */
  async createBannerJobForStudent(
    campaignId: string,
    studentId: string,
    prompt: string,
    maxSize: number,
    batchNamePrefix: string,
  ) {
    return this.prisma.$transaction(async (transaction) => {
      const existing = await transaction.generationJob.findFirst({
        where: { studentId, slot: JobSlot.BANNER },
        select: { id: true },
      });
      if (existing) return null;
      let batch = await transaction.generationBatch.findFirst({
        where: {
          campaignId,
          kind: BatchKind.BANNER,
          name: { startsWith: batchNamePrefix },
          totalJobs: { lt: maxSize },
        },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      if (!batch) {
        const count = await transaction.generationBatch.count({
          where: { campaignId, kind: BatchKind.BANNER },
        });
        batch = await transaction.generationBatch.create({
          data: {
            campaignId,
            name: `${batchNamePrefix} ${count + 1}`,
            kind: BatchKind.BANNER,
            totalJobs: 0,
          },
          select: { id: true },
        });
      }
      const job = await transaction.generationJob.create({
        data: {
          campaignId,
          studentId,
          batchId: batch.id,
          prompt,
          slot: JobSlot.BANNER,
          status: GenerationStatus.QUEUED,
        },
      });
      await transaction.generationBatch.update({
        where: { id: batch.id },
        data: { totalJobs: { increment: 1 } },
      });
      return job;
    });
  }

  /**
   * Adds newly eligible students to a currently running banner batch whenever
   * there is capacity. If that batch is full, overflow starts an immediately
   * queued supplementary batch rather than leaving new students in DRAFT.
   */
  async appendNewBannerJobsToRunningBatches(
    campaignId: string,
    targetBatchId: string,
    studentIds: string[],
    prompt: string,
    maxSize: number,
  ) {
    return this.prisma.$transaction(async (transaction) => {
      const eligibleIds = (
        await transaction.student.findMany({
          where: {
            id: { in: studentIds },
            campaignId,
            jobs: { none: { slot: JobSlot.BANNER } },
          },
          select: { id: true },
        })
      ).map((student) => student.id);
      if (!eligibleIds.length) return [] as Array<{ id: string; jobIds: string[] }>;

      const created: Array<{ id: string; jobIds: string[] }> = [];
      let remaining = eligibleIds;
      const active = await transaction.generationBatch.findFirst({
        where: {
          id: targetBatchId,
          campaignId,
          kind: BatchKind.BANNER,
          status: {
            in: [
              BatchStatus.QUEUED,
              BatchStatus.PROCESSING,
              BatchStatus.COMPLETED,
            ],
          },
          totalJobs: { lt: maxSize },
        },
        orderBy: { updatedAt: "desc" },
        select: { id: true, totalJobs: true },
      });
      if (active) {
        const added = remaining.splice(0, maxSize - active.totalJobs);
        const jobs = await Promise.all(
          added.map((studentId) =>
            transaction.generationJob.create({
              data: {
                campaignId,
                studentId,
                batchId: active.id,
                prompt,
                slot: JobSlot.BANNER,
                status: GenerationStatus.QUEUED,
              },
              select: { id: true },
            }),
          ),
        );
        if (jobs.length) {
          await transaction.generationBatch.update({
            where: { id: active.id },
            data: {
              totalJobs: { increment: jobs.length },
              // New jobs turn a just-completed batch back into a runnable
              // batch; its existing completed count remains intact.
              status: BatchStatus.QUEUED,
            },
          });
          created.push({ id: active.id, jobIds: jobs.map((job) => job.id) });
        }
      }

      while (remaining.length) {
        const added = remaining.splice(0, maxSize);
        const batchCount = await transaction.generationBatch.count({
          where: { campaignId, kind: BatchKind.BANNER },
        });
        const batch = await transaction.generationBatch.create({
          data: {
            campaignId,
            name: `Lô bổ sung ${batchCount + 1}`,
            kind: BatchKind.BANNER,
            status: BatchStatus.QUEUED,
            totalJobs: added.length,
          },
          select: { id: true },
        });
        const jobs = await Promise.all(
          added.map((studentId) =>
            transaction.generationJob.create({
              data: {
                campaignId,
                studentId,
                batchId: batch.id,
                prompt,
                slot: JobSlot.BANNER,
                status: GenerationStatus.QUEUED,
              },
              select: { id: true },
            }),
          ),
        );
        created.push({ id: batch.id, jobIds: jobs.map((job) => job.id) });
      }
      return created;
    }, { timeout: 20_000 });
  }

  private majorScopeKey(major: string | null) {
    return (major ?? "").trim().toLocaleLowerCase("vi-VN").replace(/\s+/g, " ");
  }

  async create(
    campaignId: string,
    prompt: string,
    groups: Array<{ name: string; studentIds: string[] }>,
  ) {
    return this.prisma.$transaction(async (transaction) => {
      const created = [];
      for (const group of groups) {
        const batch = await transaction.generationBatch.create({
          data: {
            campaignId,
            name: group.name,
            kind: BatchKind.BANNER,
            totalJobs: group.studentIds.length,
          },
        });
        await transaction.generationJob.createMany({
          data: group.studentIds.map((studentId) => ({
            campaignId,
            studentId,
            batchId: batch.id,
            prompt,
            status: GenerationStatus.DRAFT,
          })),
        });
        created.push(batch);
      }
      return created;
    });
  }

  list(campaignId: string, kind: BatchKind = BatchKind.OUTFIT) {
    return this.prisma.generationBatch.findMany({
      where: { campaignId, kind },
      orderBy: { createdAt: "asc" },
      include: { _count: { select: { jobs: true } } },
    });
  }

  /** Đếm job thật theo từng lô và trạng thái, để tiến độ không phụ thuộc cột
   * đếm sẵn (cột này lệch khi ảnh được mở lại hoặc reset để tạo lần nữa). */
  countJobStatuses(batchIds: string[]) {
    return this.prisma.generationJob.groupBy({
      by: ["batchId", "status"],
      where: { batchId: { in: batchIds } },
      _count: { _all: true },
    });
  }

  syncCounters(
    id: string,
    data: { completedJobs: number; failedJobs: number; totalJobs?: number; status?: BatchStatus },
  ) {
    return this.prisma.generationBatch.update({ where: { id }, data });
  }

  findById(id: string) {
    return this.prisma.generationBatch.findUnique({
      where: { id },
      include: {
        campaign: { select: { prompt: true } },
        jobs: { select: { id: true, status: true } },
      },
    });
  }

  updateStatus(id: string, status: BatchStatus) {
    return this.prisma.generationBatch.update({
      where: { id },
      data: { status },
    });
  }

  updateJobs(ids: string[], status: GenerationStatus) {
    return this.prisma.generationJob.updateMany({
      where: { id: { in: ids } },
      data: { status },
    });
  }

  updateJobPrompts(ids: string[], prompt: string) {
    if (!ids.length) return Promise.resolve({ count: 0 });
    return this.prisma.generationJob.updateMany({
      where: {
        id: { in: ids },
        slot: JobSlot.BANNER,
        prompt: { not: prompt },
      },
      // Một mediaId đang chạy gắn cứng với prompt cũ ở provider. Khi prompt
      // runtime đổi (ví dụ đổi template nền trong suốt), phải bỏ checkpoint đó
      // để lần "Tạo lại" thực sự tạo task bằng prompt mới. Nếu prompt không đổi,
      // updateMany không chạm job và mediaId vẫn được giữ để tiếp tục task cũ.
      data: { prompt, mediaId: null },
    });
  }

  /** Một lần tạo mới phải bỏ mediaId/lỗi cũ; nếu không worker chỉ poll lại task đã failed. */
  // Giữ mediaId để có thể poll tiếp task provider sau một đợt gián đoạn API.
  resetFailedJobsForRetry(ids: string[]) {
    return this.prisma.generationJob.updateMany({
      where: { id: { in: ids }, status: GenerationStatus.FAILED },
      data: {
        status: GenerationStatus.QUEUED,
      },
    });
  }

  findReadyBatches(campaignId: string, kind: BatchKind) {
    return this.prisma.generationBatch.findMany({
      where: {
        campaignId,
        kind,
        status: { in: [BatchStatus.READY, BatchStatus.PAUSED, BatchStatus.FAILED] },
      },
      select: { id: true },
    });
  }
}
