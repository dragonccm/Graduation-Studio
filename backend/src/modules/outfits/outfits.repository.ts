import {
  AssetRole,
  BatchKind,
  BatchStatus,
  GenerationStatus,
  JobSlot,
} from "@prisma/client";
import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../common/prisma.service";
import { CAMPAIGN_TEMPLATE_ROLES, CLASSIFIABLE_ROLES } from "./outfit.types";

export type OutfitJobSeed = {
  studentId: string;
  slot: JobSlot;
  sourceAssetId: string;
  prompt: string;
};

@Injectable()
export class OutfitsRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  findCampaign(id: string) {
    return this.prisma.campaign.findUnique({
      where: { id },
      select: {
        id: true,
        blousePrompt: true,
        graduationPrompt: true,
        assets: {
          where: { role: { in: CAMPAIGN_TEMPLATE_ROLES } },
          select: { role: true },
        },
      },
    });
  }

  /**
   * Sinh viên kèm ảnh nguồn, dùng để dựng kế hoạch ghép áo. Tải cả đợt trong
   * một lần là chấp nhận được vì đây là phép tổng hợp phía server; endpoint
   * danh sách chỉ trả về một trang cho trình duyệt.
   */
  findStudentsWithSources(campaignId: string) {
    return this.prisma.student.findMany({
      where: {
        campaignId,
        consentConfirmedAt: { not: null },
        photoEditPreference: "allow_edit",
        graduationAiSelected: true,
      },
      orderBy: [{ className: "asc" }, { studentCode: "asc" }],
      select: {
        id: true,
        studentCode: true,
        fullName: true,
        className: true,
        // Dùng để tách sinh viên Y khoa (đi luồng banner) khỏi luồng ghép lễ phục.
        major: true,
        assets: {
          where: { role: { in: CLASSIFIABLE_ROLES } },
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            role: true,
            origin: true,
            path: true,
            fileName: true,
            classifiedBy: true,
            classificationConfidence: true,
          },
        },
      },
    });
  }

  findUnclassifiedAssets(campaignId: string) {
    return this.prisma.asset.findMany({
      where: {
        campaignId,
        studentId: { not: null },
        role: AssetRole.UNCLASSIFIED,
      },
      select: { id: true, path: true, mimeType: true },
    });
  }

  findAsset(id: string) {
    return this.prisma.asset.findUnique({
      where: { id },
      select: {
        id: true,
        role: true,
          origin: true,
          campaignId: true,
          studentId: true,
          path: true,
          mimeType: true,
      },
    });
  }

  updateLabel(
    id: string,
    role: AssetRole,
    classifiedBy: string,
    classificationConfidence: number | null,
  ) {
    return this.prisma.asset.update({
      where: { id },
      data: { role, classifiedBy, classificationConfidence },
    });
  }

  /** Các cặp (sinh viên, vai) đã có job ghép áo, để lần chia lô sau không tạo trùng. */
  async findExistingOutfitSlots(campaignId: string) {
    const jobs = await this.prisma.generationJob.findMany({
      where: { campaignId, slot: { not: JobSlot.BANNER } },
      select: { studentId: true, slot: true },
    });
    return new Set(jobs.map((job) => `${job.studentId}:${job.slot}`));
  }

  countOutfitBatches(campaignId: string) {
    return this.prisma.generationBatch.count({
      where: { campaignId, kind: BatchKind.OUTFIT },
    });
  }

  /**
   * Chèn sinh viên mới vào ĐÚNG lô ghép lễ phục đang có còn chỗ (thay vì luôn
   * mở lô mới), chỉ mở lô mới cho phần dư. Dùng khi khoa bổ sung sinh viên giữa
   * chừng: họ vào thẳng patch đang chạy, không nằm rời ra một lô lẻ.
   *
   * Trả về các lô bị đụng tới kèm id job vừa tạo, để nơi gọi enqueue đúng job
   * mới — không đụng job cũ đã xong hoặc đang lỗi trong cùng lô.
   */
  async appendOutfitJobs(
    campaignId: string,
    seeds: OutfitJobSeed[],
    maxSize: number,
  ) {
    return this.prisma.$transaction(async (transaction) => {
      const touched: Array<{
        id: string;
        name: string;
        jobIds: string[];
        created: boolean;
      }> = [];
      const remaining = [...seeds];
      // Chèn hàng trăm sinh viên bổ sung là một thao tác quản trị hiếm khi chạy;
      // giới hạn 5 giây mặc định của Prisma quá ngắn nên cả lượt nạp đổ vỡ.

      // 1) Đổ vào các lô còn chỗ, cũ trước để lấp đầy dần.
      const open = await transaction.generationBatch.findMany({
        where: {
          campaignId,
          kind: BatchKind.OUTFIT,
          totalJobs: { lt: maxSize },
        },
        orderBy: { createdAt: "asc" },
        select: { id: true, name: true, totalJobs: true },
      });
      for (const batch of open) {
        if (!remaining.length) break;
        const take = remaining.splice(0, maxSize - batch.totalJobs);
        if (!take.length) continue;
        const jobIds: string[] = [];
        for (const seed of take) {
          const job = await transaction.generationJob.create({
            data: {
              campaignId,
              batchId: batch.id,
              studentId: seed.studentId,
              slot: seed.slot,
              sourceAssetId: seed.sourceAssetId,
              prompt: seed.prompt,
              status: GenerationStatus.DRAFT,
            },
            select: { id: true },
          });
          jobIds.push(job.id);
        }
        await transaction.generationBatch.update({
          where: { id: batch.id },
          data: {
            totalJobs: { increment: jobIds.length },
            status: BatchStatus.QUEUED,
          },
        });
        touched.push({ id: batch.id, name: batch.name, jobIds, created: false });
      }

      // 2) Phần dư mới mở lô mới.
      let index = await transaction.generationBatch.count({
        where: { campaignId, kind: BatchKind.OUTFIT },
      });
      while (remaining.length) {
        const take = remaining.splice(0, maxSize);
        index += 1;
        const batch = await transaction.generationBatch.create({
          data: {
            campaignId,
            name: `Lô ghép lễ phục ${index}`,
            kind: BatchKind.OUTFIT,
            totalJobs: take.length,
          },
          select: { id: true, name: true },
        });
        const jobIds: string[] = [];
        for (const seed of take) {
          const job = await transaction.generationJob.create({
            data: {
              campaignId,
              batchId: batch.id,
              studentId: seed.studentId,
              slot: seed.slot,
              sourceAssetId: seed.sourceAssetId,
              prompt: seed.prompt,
              status: GenerationStatus.DRAFT,
            },
            select: { id: true },
          });
          jobIds.push(job.id);
        }
        touched.push({ id: batch.id, name: batch.name, jobIds, created: true });
      }
      return touched;
    }, { maxWait: 30_000, timeout: 300_000 });
  }

  /**
   * Ảnh ghép lễ phục chưa hề có kết quả (chưa tạo, đang chờ, hoặc tạo lỗi) mà
   * vẫn còn ảnh gốc của sinh viên — nguồn để đẩy thẳng qua hàng duyệt.
   */
  findPendingOutfitJobsWithSource(campaignId: string) {
    return this.prisma.generationJob.findMany({
      where: {
        campaignId,
        slot: { not: JobSlot.BANNER },
        status: {
          in: [
            GenerationStatus.DRAFT,
            GenerationStatus.QUEUED,
            GenerationStatus.FAILED,
          ],
        },
        sourceAssetId: { not: null },
      },
      select: {
        id: true,
        batchId: true,
        status: true,
        student: { select: { studentCode: true, fullName: true } },
        sourceAsset: {
          select: {
            id: true,
            path: true,
            mimeType: true,
            size: true,
            checksum: true,
          },
        },
      },
    });
  }

  /**
   * Gắn ảnh gốc làm kết quả của job rồi đẩy sang hàng duyệt. Dùng thẳng đường
   * dẫn của ảnh gốc, không nhân bản file: giống hệt nút "Dùng ảnh gốc" ở màn
   * duyệt nên người duyệt thấy đúng thứ họ sẽ giao đi.
   */
  useOriginalAsOutput(
    jobId: string,
    output: {
      path: string;
      mimeType: string;
      size: number;
      checksum: string;
      width: number;
      height: number;
    },
  ) {
    return this.prisma.$transaction(async (transaction) => {
      await transaction.generationOutput.create({
        data: { jobId, ...output },
      });
      await transaction.generationJob.update({
        where: { id: jobId },
        data: {
          outputPath: output.path,
          status: GenerationStatus.REVIEW_REQUIRED,
          error: null,
        },
      });
    });
  }

  /** Đánh dấu các job vừa đẩy vào hàng đợi để tiến độ lô hiển thị đúng. */
  markJobsQueued(ids: string[]) {
    if (!ids.length) return Promise.resolve({ count: 0 });
    return this.prisma.generationJob.updateMany({
      where: { id: { in: ids } },
      data: { status: GenerationStatus.QUEUED },
    });
  }

  async createBatches(
    campaignId: string,
    groups: Array<{ name: string; jobs: OutfitJobSeed[] }>,
  ) {
    return this.prisma.$transaction(async (transaction) => {
      const created = [];
      for (const group of groups) {
        const batch = await transaction.generationBatch.create({
          data: {
            campaignId,
            name: group.name,
            kind: BatchKind.OUTFIT,
            totalJobs: group.jobs.length,
          },
        });
        await transaction.generationJob.createMany({
          data: group.jobs.map((job) => ({
            campaignId,
            batchId: batch.id,
            studentId: job.studentId,
            slot: job.slot,
            sourceAssetId: job.sourceAssetId,
            prompt: job.prompt,
            status: GenerationStatus.DRAFT,
          })),
        });
        created.push(batch);
      }
      return created;
    });
  }
}
