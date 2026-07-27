import { AssetOrigin, AssetRole } from "@prisma/client";
import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../common/prisma.service";
import type { StoredFile } from "../../common/storage/storage.types";

@Injectable()
export class AssetsRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  findCampaign(id: string) {
    return this.prisma.campaign.findUnique({
      where: { id },
      select: { id: true },
    });
  }

  findStudents(campaignId: string) {
    return this.prisma.student.findMany({
      where: { campaignId },
      select: {
        id: true,
        studentCode: true,
        blouseFileName: true,
        graduationFileName: true,
      },
    });
  }

  /** Mỗi vai ảnh mẫu của đợt chỉ giữ đúng một ảnh: tải lại là thay ảnh cũ. */
  async replaceTemplate(
    campaignId: string,
    role: AssetRole,
    fileName: string,
    mimeType: string,
    stored: StoredFile,
  ) {
    return this.prisma.$transaction(async (transaction) => {
      await transaction.asset.deleteMany({ where: { campaignId, role } });
      return transaction.asset.create({
        data: { campaignId, role, fileName, mimeType, ...stored },
      });
    });
  }

  findCampaignTemplates(campaignId: string, roles: AssetRole[]) {
    return this.prisma.asset.findMany({
      where: { campaignId, role: { in: roles } },
      select: { id: true, role: true, fileName: true, path: true },
    });
  }

  /**
   * Không còn khóa unique [studentId, role] nên upsert phải tự tìm bản ghi cũ.
   * Chỉ thay ảnh sinh viên tự nộp: ảnh do hệ thống ghép chỉ được thay qua hàng
   * duyệt, không phải qua upload.
   */
  async upsertStudentAsset(
    campaignId: string,
    studentId: string,
    role: AssetRole,
    fileName: string,
    mimeType: string,
    stored: StoredFile,
  ) {
    const existing = await this.prisma.asset.findFirst({
      where: { studentId, role, origin: AssetOrigin.UPLOADED },
      select: { id: true },
    });
    if (existing)
      return this.prisma.asset.update({
        where: { id: existing.id },
        data: { fileName, mimeType, ...stored },
      });
    return this.prisma.asset.create({
      data: {
        campaignId,
        studentId,
        role,
        origin: AssetOrigin.UPLOADED,
        // Tải lên theo thư mục blouse/cử nhân chính là người vận hành gán nhãn;
        // thư mục chưa phân loại thì để trống chờ bước Ghép áo.
        classifiedBy: role === AssetRole.UNCLASSIFIED ? null : "operator",
        fileName,
        mimeType,
        ...stored,
      },
    });
  }
}
