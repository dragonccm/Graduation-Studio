import { AssetOrigin, AssetRole } from "@prisma/client";
import { Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectQueue } from "@nestjs/bullmq";
import type { Queue } from "bullmq";
import { PrismaService } from "../../common/prisma.service";
import { StorageService } from "../../common/storage/storage.service";
import { AuditService } from "../audit/audit.service";
import { ExternalStudentApiClient } from "./external-student-api.client";

const EXTENSION_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export type PhotoImportResult = {
  downloaded: number;
  skippedExisting: number;
  failed: number;
  failedCodes: string[];
};

/**
 * `photoUrl` từ API sinh viên là link MinIO có chữ ký, hết hạn sau vài phút để
 * bảo mật. Vì vậy ảnh phải được tải về storage của hệ thống NGAY khi có link
 * còn sống (lúc gọi API tươi trong `importExternal`) — không được lưu URL rồi
 * dựa vào nó còn sống ở một bước sau. Đây là service duy nhất chuyển ảnh từ
 * "link tạm bên ngoài" thành "Asset do hệ thống kiểm soát".
 */
@Injectable()
export class StudentPhotoImportService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(StorageService) private readonly storage: StorageService,
    @Inject(ExternalStudentApiClient)
    private readonly externalApi: ExternalStudentApiClient,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ConfigService) private readonly config: ConfigService,
    @InjectQueue("cutout") private readonly cutoutQueue: Queue,
  ) {}

  /**
   * Tải ảnh cho các sinh viên CHƯA có ảnh nào do vận hành tải tay từ trước.
   * An toàn để gọi lại nhiều lần (vận hành bấm "tải ảnh còn thiếu"): sinh viên
   * đã có ảnh sẽ được bỏ qua, không tải chồng hay tốn băng thông.
   */
  async importMissingPhotos(
    campaignId: string,
    students: Array<{ id: string; studentCode: string; photoUrl: string }>,
    actor: string,
  ): Promise<PhotoImportResult> {
    const candidates = students.filter((student) => student.photoUrl.trim());
    if (!candidates.length)
      return { downloaded: 0, skippedExisting: 0, failed: 0, failedCodes: [] };

    const existing = await this.prisma.asset.findMany({
      where: {
        studentId: { in: candidates.map((student) => student.id) },
        origin: AssetOrigin.UPLOADED,
      },
      select: { studentId: true },
    });
    const hasPhoto = new Set(existing.map((asset) => asset.studentId));
    const toDownload = candidates.filter((student) => !hasPhoto.has(student.id));
    const skippedExisting = candidates.length - toDownload.length;

    const concurrency = Math.min(
      32,
      Math.max(
        1,
        Number(this.config.get("STUDENT_PHOTO_DOWNLOAD_CONCURRENCY", "12")),
      ),
    );
    let downloaded = 0;
    const failedCodes: string[] = [];
    for (let offset = 0; offset < toDownload.length; offset += concurrency) {
      const chunk = toDownload.slice(offset, offset + concurrency);
      const results = await Promise.all(
        chunk.map((student) => this.downloadOne(campaignId, student)),
      );
      for (const [index, ok] of results.entries()) {
        if (ok) downloaded += 1;
        else failedCodes.push(chunk[index].studentCode);
      }
    }

    await this.audit.write(actor, "students.import_photos", "campaign", campaignId, {
      requested: candidates.length,
      skippedExisting,
      downloaded,
      failed: failedCodes.length,
    });
    return { downloaded, skippedExisting, failed: failedCodes.length, failedCodes };
  }

  private async downloadOne(
    campaignId: string,
    student: { id: string; studentCode: string; photoUrl: string },
  ) {
    const photo = await this.externalApi.downloadPhoto(student.photoUrl);
    if (!photo) return false;
    const extension = EXTENSION_BY_MIME[photo.mimeType] ?? "jpg";
    const stored = await this.storage.save(
      `${campaignId}/sources/unclassified/${student.studentCode}.${extension}`,
      photo.buffer,
    );
    const asset = await this.prisma.asset.create({
      data: {
        campaignId,
        studentId: student.id,
        role: AssetRole.UNCLASSIFIED,
        origin: AssetOrigin.UPLOADED,
        // Chưa ai gán nhãn: ảnh này chờ bước Ghép áo phân loại, giống hệt ảnh
        // vận hành tự tải lên qua thư mục "chưa phân loại".
        classifiedBy: null,
        fileName: `${student.studentCode}.${extension}`,
        mimeType: photo.mimeType,
        ...stored,
      },
    });
    await this.cutoutQueue.add(
      "source-cutout",
      { assetId: asset.id },
      {
        jobId: `source-cutout-${asset.id}`,
        attempts: 2,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: 1000,
        removeOnFail: 1000,
      },
    );
    return true;
  }
}
