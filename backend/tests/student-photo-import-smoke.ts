/**
 * `photoUrl` từ API sinh viên là link MinIO có chữ ký, hết hạn sau vài phút.
 * Bài test này chốt ba hành vi bắt buộc của `StudentPhotoImportService`:
 *   1. Ảnh tải được thì lưu thật vào storage và tạo Asset UNCLASSIFIED.
 *   2. Một link chết không được làm sập cả lô — các ảnh khác vẫn tải tiếp.
 *   3. Gọi lại chỉ tải bù phần còn thiếu, không tải lại ảnh đã có.
 */
import { ConfigService } from "@nestjs/config";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { AssetOrigin, AssetRole, PrismaClient } from "@prisma/client";
import { AuditService } from "../src/modules/audit/audit.service";
import { LocalStorageService } from "../src/common/storage/local-storage.service";
import { S3StorageService } from "../src/common/storage/s3-storage.service";
import { StorageService } from "../src/common/storage/storage.service";
import { PrismaService } from "../src/common/prisma.service";
import { StudentPhotoImportService } from "../src/modules/students/student-photo-import.service";
import type { ExternalStudentApiClient } from "../src/modules/students/external-student-api.client";

const workspace = join(__dirname, "../..");
const prisma = new PrismaClient() as unknown as PrismaService;

function check(condition: unknown, message: string) {
  if (!condition) throw new Error(`Sai kỳ vọng: ${message}`);
}

/** Giả lập MinIO: link "alive" trả ảnh, link "dead" mô phỏng chữ ký đã hết hạn. */
const fakeExternalApi = {
  async downloadPhoto(url: string) {
    if (url.includes("dead")) return null;
    return { buffer: Buffer.from("fake-image-bytes"), mimeType: "image/jpeg" };
  },
} as unknown as ExternalStudentApiClient;

async function main() {
  const config = new ConfigService({ STORAGE_DRIVER: "local", UPLOADS_DIR: "./uploads" });
  const storage = new StorageService(
    config,
    new LocalStorageService(config),
    new S3StorageService(config),
  );
  const importer = new StudentPhotoImportService(
    prisma,
    storage,
    fakeExternalApi,
    new AuditService(prisma),
    config,
  );

  let campaignId = "";
  try {
    const campaign = await prisma.campaign.create({
      data: { name: "Kiểm thử tải ảnh", faculty: "Test", prompt: "test" },
    });
    campaignId = campaign.id;
    const [alive, dead] = await Promise.all([
      prisma.student.create({
        data: {
          campaignId,
          studentCode: "PHOTO001",
          fullName: "Link còn sống",
          className: "TEST",
        },
      }),
      prisma.student.create({
        data: {
          campaignId,
          studentCode: "PHOTO002",
          fullName: "Link đã hết hạn",
          className: "TEST",
        },
      }),
    ]);

    const students = [
      { id: alive.id, studentCode: alive.studentCode, photoUrl: "https://fake.test/alive.jpg" },
      { id: dead.id, studentCode: dead.studentCode, photoUrl: "https://fake.test/dead.jpg" },
    ];

    const first = await importer.importMissingPhotos(campaignId, students, "smoke-test");
    check(first.downloaded === 1, `1 ảnh phải tải được, nhận ${first.downloaded}`);
    check(first.failed === 1, `1 ảnh phải thất bại, nhận ${first.failed}`);
    check(
      first.failedCodes[0] === "PHOTO002",
      `mã sinh viên lỗi phải là PHOTO002, nhận ${first.failedCodes.join(",")}`,
    );
    check(first.skippedExisting === 0, "lượt đầu chưa ai có ảnh nên không được bỏ qua ai");

    const asset = await prisma.asset.findFirstOrThrow({ where: { studentId: alive.id } });
    check(asset.role === AssetRole.UNCLASSIFIED, `ảnh tải về phải chưa phân loại, nhận ${asset.role}`);
    check(asset.origin === AssetOrigin.UPLOADED, `nguồn ảnh phải là UPLOADED, nhận ${asset.origin}`);
    check(asset.classifiedBy === null, "ảnh tự động tải chưa ai gán nhãn");
    const saved = await storage.read(asset.path);
    check(saved.toString() === "fake-image-bytes", "file lưu trên đĩa phải đúng nội dung đã tải");

    // Gọi lại với cùng danh sách: PHOTO001 đã có ảnh nên phải được bỏ qua,
    // PHOTO002 vẫn chưa có nên vẫn được thử tải lại (link vẫn "dead").
    const second = await importer.importMissingPhotos(campaignId, students, "smoke-test");
    check(second.skippedExisting === 1, `phải bỏ qua 1 sinh viên đã có ảnh, nhận ${second.skippedExisting}`);
    check(second.downloaded === 0, "không có ảnh mới nào tải được ở lượt hai");
    check(second.failed === 1, "PHOTO002 vẫn chưa có ảnh nên vẫn phải thử lại và vẫn thất bại");
    check(
      (await prisma.asset.count({ where: { studentId: alive.id } })) === 1,
      "gọi lại không được tạo thêm Asset trùng cho sinh viên đã có ảnh",
    );

    console.log(
      JSON.stringify({
        status: "ok",
        firstPass: first,
        secondPass: second,
      }),
    );
  } finally {
    if (campaignId) {
      await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
      await rm(join(workspace, "uploads", campaignId), { recursive: true, force: true });
    }
    await prisma.$disconnect();
  }
}

void main();
