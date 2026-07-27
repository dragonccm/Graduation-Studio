import { copyFile, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { AssetRole, GenerationStatus, PrismaClient } from "@prisma/client";
import { authenticate, request } from "./api-test-client";

const workspace = join(__dirname, "../..");
const uploadsRoot = join(workspace, "uploads");
const sourcePath = "e2e-banner-result.jpg";
const prisma = new PrismaClient();

async function main() {
  let campaignId = "";
  try {
    await authenticate();
    // Export chỉ đọc file qua stream, không validate bằng Sharp, nên không cần
    // ảnh JPEG thật — tự tạo fixture tối thiểu thay vì phụ thuộc một file được
    // để lại từ generation-e2e.ts (bài test khác, gọi ImageFX thật, không nằm
    // trong test:api và có thể không tồn tại trên máy đang chạy).
    await writeFile(join(uploadsRoot, sourcePath), Buffer.from("fake-banner-bytes"));
    const file = await stat(join(uploadsRoot, sourcePath));
    const campaign = await prisma.campaign.create({ data: { name: "Smoke review export", faculty: "E2E", prompt: "test", aspectRatio: "3:4" } });
    campaignId = campaign.id;
    const student = await prisma.student.create({ data: { campaignId, studentCode: "EXPORT001", fullName: "Sinh viên xuất ảnh", className: "E2E", blouseFileName: sourcePath, graduationFileName: sourcePath, consentConfirmedAt: new Date(), consentSource: "smoke" } });
    const failedStudent = await prisma.student.create({ data: { campaignId, studentCode: "EXPORT002", fullName: "Sinh viên đang lỗi", className: "E2E", blouseFileName: sourcePath, consentConfirmedAt: new Date(), consentSource: "smoke" } });
    await prisma.asset.createMany({ data: [AssetRole.TEMPLATE, AssetRole.BLOUSE, AssetRole.GRADUATION].map((role) => ({ campaignId, studentId: role === AssetRole.TEMPLATE ? null : student.id, role, fileName: sourcePath, path: sourcePath, mimeType: "image/jpeg", size: file.size, checksum: "smoke" })) });
    const batch = await prisma.generationBatch.create({ data: { campaignId, name: "Lô 1", totalJobs: 1, completedJobs: 1, status: "COMPLETED" } });
    const job = await prisma.generationJob.create({ data: { campaignId, studentId: student.id, batchId: batch.id, prompt: "test", status: GenerationStatus.REVIEW_REQUIRED, outputPath: sourcePath } });
    await prisma.generationOutput.create({ data: { jobId: job.id, path: sourcePath, mimeType: "image/jpeg", size: file.size, checksum: "smoke", width: 768, height: 1024 } });
    await prisma.asset.create({ data: { campaignId, studentId: failedStudent.id, role: AssetRole.BLOUSE, fileName: sourcePath, path: sourcePath, mimeType: "image/jpeg", size: file.size, checksum: "smoke" } });
    await prisma.generationJob.create({ data: { campaignId, studentId: failedStudent.id, batchId: batch.id, prompt: "test failed", status: GenerationStatus.FAILED, attempt: 3, error: "provider unavailable" } });

    const queue = await request<{ items: Array<{ id: string }>; total: number }>(`/campaigns/${campaignId}/reviews?reviewer=E2E&tier=quick&page=1&pageSize=50`);
    if (queue.total !== 1 || queue.items[0]?.id !== job.id) throw new Error("Hàng duyệt không trả đúng job.");
    const standardized = await request<{ students: number; url: string }>(`/campaigns/${campaignId}/students/standardized-export`, { method: "POST" });
    const standardizedPath = decodeURIComponent(standardized.url.replace(/^\/files\//, ""));
    const standardizedWorkbook = await readFile(join(uploadsRoot, standardizedPath));
    if (standardized.students !== 2 || !standardizedWorkbook.includes(Buffer.from("xl/worksheets/sheet1.xml")))
      throw new Error("Không tạo được Excel dữ liệu đã chuẩn hóa.");
    const rescue = await request<{ students: number; files: number; sourcePhotos: number; failedJobs: number; resumableJobs: number; url: string }>(`/campaigns/${campaignId}/exports`, { method: "POST" });
    const rescuePath = decodeURIComponent(rescue.url.replace(/^\/files\//, ""));
    const rescueBytes = await readFile(join(uploadsRoot, rescuePath));
    for (const expectedEntry of ["danh-sach-ban-giao.xlsx", "trang-thai/checkpoint.json", "anh-cu/E2E/EXPORT002/01-blouse-e2e-banner-result.jpg", "anh-moi/E2E/EXPORT001.jpg"]) {
      if (!rescueBytes.includes(Buffer.from(expectedEntry)))
        throw new Error(`Gói cứu hộ thiếu ${expectedEntry}.`);
    }
    if (rescue.students !== 2 || rescue.files !== 1 || rescue.sourcePhotos !== 3 || rescue.failedJobs !== 1 || rescue.resumableJobs !== 1)
      throw new Error(`Gói cứu hộ không giữ đủ dữ liệu/checkpoint của job lỗi: ${JSON.stringify({ students: rescue.students, files: rescue.files, sourcePhotos: rescue.sourcePhotos, failedJobs: rescue.failedJobs, resumableJobs: rescue.resumableJobs })}`);
    await request(`/reviews/${job.id}/claim`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reviewer: "E2E" }) });
    await request(`/reviews/${job.id}/decision`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reviewer: "E2E", decision: "APPROVED" }) });
    const exported = await request<{ files: number; sourcePhotos: number; url: string }>(`/campaigns/${campaignId}/exports`, { method: "POST" });
    const relative = decodeURIComponent(exported.url.replace(/^\/files\//, ""));
    await copyFile(join(uploadsRoot, relative), join(uploadsRoot, "e2e-approved-export.zip"));
    const packageBytes = await readFile(join(uploadsRoot, "e2e-approved-export.zip"));
    for (const expectedEntry of ["danh-sach-ban-giao.xlsx", "trang-thai/checkpoint.json", "anh-cu/E2E/EXPORT001/01-blouse-e2e-banner-result.jpg", "anh-cu/E2E/EXPORT001/02-graduation-e2e-banner-result.jpg", "anh-cu/E2E/EXPORT002/01-blouse-e2e-banner-result.jpg", "anh-moi/E2E/EXPORT001.jpg"]) {
      if (!packageBytes.includes(Buffer.from(expectedEntry)))
        throw new Error(`Gói bàn giao thiếu ${expectedEntry}.`);
    }
    if (exported.files !== 1 || exported.sourcePhotos !== 3)
      throw new Error(`Thống kê gói bàn giao không đúng: files=${exported.files}, sourcePhotos=${exported.sourcePhotos}`);
    console.log(JSON.stringify({ status: "ok", reviewItems: queue.total, exportedFiles: exported.files, sourcePhotos: exported.sourcePhotos, export: "uploads/e2e-approved-export.zip" }));
  } finally {
    if (campaignId) await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
    if (campaignId) await rm(join(uploadsRoot, campaignId), { recursive: true, force: true });
    await prisma.$disconnect();
  }
}

void main();
