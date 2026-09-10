import {
  AssetOrigin,
  AssetRole,
  GenerationStatus,
  JobSlot,
  OutputKind,
  ReviewDecision,
} from "@prisma/client";
import { ConflictException, Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../common/prisma.service";

@Injectable()
export class ReviewsRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async list(
    campaignId: string,
    reviewer: string,
    tier: "quick" | "detailed" | "approved",
    kind: "banner" | "outfit",
    className: string | undefined,
    page: number,
    pageSize: number,
  ) {
    const now = new Date();
    const where = {
      campaignId,
      // Ảnh ghép áo và ảnh banner là hai hàng duyệt tách biệt.
      slot: kind === "outfit" ? { not: JobSlot.BANNER } : JobSlot.BANNER,
      status:
        tier === "detailed"
          ? GenerationStatus.SUSPICIOUS
          : tier === "approved"
            ? GenerationStatus.APPROVED
            : {
                in: [
                  GenerationStatus.REVIEW_REQUIRED,
                  GenerationStatus.CUTOUT_PROCESSING,
                ],
              },
      ...(className ? { student: { className } } : {}),
      OR: [
        { assignedTo: null },
        { assignedTo: reviewer },
        { lockExpiresAt: { lt: now } },
      ],
    };
    const [total, items] = await this.prisma.$transaction([
      this.prisma.generationJob.count({ where }),
      this.prisma.generationJob.findMany({
        where,
        orderBy: { updatedAt: "asc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          outputs: { orderBy: { createdAt: "desc" } },
          // Ảnh nguồn đã ghép áo lên: người duyệt cần đối chiếu mặt với ảnh này.
          sourceAsset: true,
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
          campaign: {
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
          },
        },
      }),
    ]);
    return { total, page, pageSize, items };
  }

  claim(id: string, reviewer: string, expiresAt: Date) {
    const now = new Date();
    return this.prisma.generationJob.updateMany({
      where: {
        id,
        status: {
          in: [
            GenerationStatus.REVIEW_REQUIRED,
            GenerationStatus.CUTOUT_PROCESSING,
            GenerationStatus.SUSPICIOUS,
          ],
        },
        OR: [
          { assignedTo: null },
          { assignedTo: reviewer },
          { lockExpiresAt: { lt: now } },
        ],
      },
      data: { assignedTo: reviewer, lockExpiresAt: expiresAt },
    });
  }

  reopenApproved(id: string) {
    return this.prisma.generationJob.updateMany({
      where: {
        id,
        status: GenerationStatus.APPROVED,
      },
      data: {
        status: GenerationStatus.REVIEW_REQUIRED,
        assignedTo: null,
        lockExpiresAt: null,
      },
    });
  }

  findForDecision(id: string) {
    return this.prisma.generationJob.findUnique({
      where: { id },
      include: {
        outputs: { orderBy: { createdAt: "desc" } },
        // Cần file ảnh gốc để có thể promote thẳng ảnh sinh viên thay cho ảnh AI.
        sourceAsset: true,
        campaign: { select: { prompt: true } },
      },
    });
  }

  findForManualUpload(id: string) {
    return this.prisma.generationJob.findUnique({
      where: { id },
      select: {
        id: true,
        campaignId: true,
        slot: true,
        status: true,
        student: { select: { studentCode: true } },
      },
    });
  }

  /**
   * Thay ảnh AI bằng ảnh người duyệt tải tay: thêm output mới (thành ảnh hiển
   * thị vì list lấy output mới nhất) và trỏ outputPath sang file mới. Giữ nguyên
   * trạng thái duyệt để ảnh vẫn nằm trong hàng chờ người duyệt bấm Chấp nhận.
   */
  attachManualOutput(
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
      const created = await transaction.generationOutput.create({
        data: { jobId, ...output },
      });
      await transaction.generationJob.update({
        where: { id: jobId },
        data: { outputPath: output.path, error: null },
      });
      return created;
    });
  }

  findForBannerComparison(id: string) {
    return this.prisma.generationJob.findUnique({
      where: { id },
      include: {
        outputs: { orderBy: { createdAt: "desc" } },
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
              take: 1,
            },
          },
        },
        campaign: {
          include: {
            assets: {
              where: { role: AssetRole.TEMPLATE },
              orderBy: { createdAt: "asc" },
              take: 1,
            },
          },
        },
      },
    });
  }

  /**
   * promoteRole khác null nghĩa là ảnh ghép vừa được duyệt đạt và phải trở thành
   * ảnh nguồn của sinh viên. Việc này nằm chung transaction với bản ghi duyệt:
   * không thể có chuyện job đã APPROVED mà ảnh nguồn chưa được ghi, hoặc ngược lại.
   */
  async decide(
    job: {
      id: string;
      campaignId: string;
      studentId: string;
      sourceAssetId: string | null;
    },
    output: {
      id: string;
      path: string;
      mimeType: string;
      size: number;
      checksum: string;
    },
    decision: ReviewDecision,
    reviewer: string,
    promoteRole: AssetRole | null,
    reason?: string,
    retryPrompt?: string,
    // Khi khác null, promote ảnh này (ảnh gốc sinh viên) làm ảnh nguồn thay cho
    // ảnh AI. Bản ghi duyệt vẫn tham chiếu `output` (ảnh AI đã được xem).
    promoteOverride?: {
      path: string;
      mimeType: string;
      size: number;
      checksum: string;
    } | null,
    // Khi khác null, thêm output mới (ảnh gốc) làm ảnh HIỂN THỊ/GIAO NỘP: đây là
    // ảnh mà màn duyệt, xuất ZIP và đẩy API dùng. "Dùng ảnh gốc" cần cái này để
    // kết quả thực sự đổi sang ảnh gốc, không chỉ đổi ảnh nguồn cho banner.
    replaceOutput?: {
      path: string;
      mimeType: string;
      size: number;
      checksum: string;
      width: number;
      height: number;
    } | null,
  ) {
    const status =
      decision === ReviewDecision.APPROVED
        ? GenerationStatus.APPROVED
        : decision === ReviewDecision.SUSPICIOUS
          ? GenerationStatus.SUSPICIOUS
          : GenerationStatus.QUEUED;
    return this.prisma.$transaction(async (transaction) => {
      // Chốt quyền duyệt bằng chính điều kiện trạng thái, trong cùng giao dịch:
      // khi hai người mở cùng một ảnh, chỉ người bấm trước ghi được. Khóa
      // assignedTo không đủ vì nó được gỡ ngay sau mỗi lần duyệt, nên người thứ
      // hai vẫn lọt qua và duyệt đè lên ảnh đã có kết quả.
      const claimed = await transaction.generationJob.updateMany({
        where: {
          id: job.id,
          status: {
            in: [
              GenerationStatus.REVIEW_REQUIRED,
              GenerationStatus.CUTOUT_PROCESSING,
              GenerationStatus.SUSPICIOUS,
              GenerationStatus.REJECTED,
            ],
          },
        },
        data: {
          status,
          assignedTo: null,
          lockExpiresAt: null,
          ...(decision === ReviewDecision.REJECTED
            ? { mediaId: null, error: null, ...(retryPrompt ? { prompt: retryPrompt } : {}) }
            : {}),
        },
      });
      if (!claimed.count)
        throw new ConflictException(
          "Ảnh này vừa được người khác duyệt xong.",
        );
      await transaction.review.create({
        data: {
          jobId: job.id,
          outputId: output.id,
          decision,
          reviewer,
          reason,
          assignedTo: reviewer,
        },
      });
      // "Dùng ảnh gốc": ảnh gốc trở thành output mới nhất (ảnh hiển thị/giao nộp)
      // và outputPath trỏ sang nó, để duyệt lại/tải trang/xuất/đẩy API đều dùng
      // ảnh gốc chứ không phải ảnh AI cũ.
      if (replaceOutput) {
        await transaction.generationOutput.deleteMany({
          where: { jobId: job.id },
        });
        await transaction.generationOutput.create({
          data: { jobId: job.id, kind: OutputKind.GENERATED, ...replaceOutput },
        });
        const sourceCutout = await transaction.asset.findFirst({
          where: {
            studentId: job.studentId,
            origin: AssetOrigin.SYNTHESIZED,
            sourceAssetId: { not: null },
          },
        });
        if (sourceCutout) {
          await transaction.generationOutput.create({
            data: {
              jobId: job.id,
              kind: OutputKind.CUTOUT,
              path: sourceCutout.path,
              mimeType: sourceCutout.mimeType,
              width: 600,
              height: 900,
              size: sourceCutout.size,
              checksum: sourceCutout.checksum,
            },
          });
        }
        await transaction.generationJob.update({
          where: { id: job.id },
          data: { outputPath: replaceOutput.path },
        });
      }
      if (!promoteRole) return;
      // Ghép lại sau khi bị loại sẽ tạo ảnh mới cho cùng một vai; bỏ ảnh ghép cũ
      // để giữ đúng quy tắc mỗi vai chỉ có một ảnh dùng được. Ảnh sinh viên tự
      // nộp không bao giờ bị đụng tới.
      await transaction.asset.deleteMany({
        where: {
          studentId: job.studentId,
          role: promoteRole,
          origin: AssetOrigin.SYNTHESIZED,
        },
      });
      const promoted = promoteOverride ?? output;
      await transaction.asset.create({
        data: {
          campaignId: job.campaignId,
          studentId: job.studentId,
          role: promoteRole,
          origin: AssetOrigin.SYNTHESIZED,
          classifiedBy: promoteOverride ? "reviewer:original" : "system",
          sourceAssetId: job.sourceAssetId,
          fileName: promoted.path.split("/").pop() ?? promoted.path,
          mimeType: promoted.mimeType,
          path: promoted.path,
          size: promoted.size,
          checksum: promoted.checksum,
        },
      });
    });
  }

}
