import {
  AssetOrigin,
  AssetRole,
  BatchKind,
  BatchStatus,
  GenerationStatus,
  JobSlot,
  PrismaClient,
} from "@prisma/client";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const [campaignId, batchId] = process.argv.slice(2);

if (!campaignId || !batchId) {
  throw new Error(
    "Cách dùng: tsx scripts/convert-batch-to-outfit.ts <campaignId> <batchId>",
  );
}

const genderAndPoseGuard = `

THIẾT LẬP BẮT BUỘC CHO GÓI NÀY — DÁNG KHOANH TAY VÀ GIỚI TÍNH:
- Dựng ảnh chân dung dọc 3:4 từ ngang eo/hông đến hết nón; người mẫu đứng thẳng, nhìn vào máy ảnh. Quy tắc này ưu tiên cao hơn tư thế trong ảnh gốc.
- Bắt buộc khoanh hai tay tự nhiên trước ngực ở tầm trung. Chỉ có đúng hai tay, hai cánh tay và giải phẫu/ngón tay tự nhiên; không cầm đạo cụ.
- Suy ra giới tính thể hiện từ Ảnh 2. Nếu là nam, dựng dáng nam tự nhiên: vai, cổ, thân người, cánh tay và bàn tay nam cân đối với khuôn mặt; trang phục ôm vừa vặn theo dáng nam. Nếu là nữ, dựng dáng nữ tự nhiên tương ứng; không dùng dáng của người mẫu tham chiếu.
- Không thay đổi khuôn mặt, đặc điểm nhận diện, màu da, tóc hoặc giới tính thể hiện của người trong Ảnh 2.`;

async function main() {
  const prisma = new PrismaClient();
  try {
    const archive = await readFile(resolve("..", "archiveprompt.md"), "utf8");
    const section = archive.match(/===thay đồ====\s*([\s\S]*?)\s*===đổi người===/);
    if (!section) throw new Error("Không trích được mục 'thay đồ' trong archiveprompt.md.");
    const prompt = `${section[1].trim()}${genderAndPoseGuard}`;

    const batch = await prisma.generationBatch.findUnique({
      where: { id: batchId },
      select: { campaignId: true },
    });
    if (!batch || batch.campaignId !== campaignId)
      throw new Error("Không tìm thấy lô thuộc đúng đợt đã chỉ định.");

    const jobs = await prisma.generationJob.findMany({
      where: { batchId },
      include: {
        student: {
          select: {
            assets: {
              where: { origin: AssetOrigin.UPLOADED },
              orderBy: { createdAt: "asc" },
              select: { id: true },
            },
          },
        },
      },
    });
    if (!jobs.length) throw new Error("Lô không có job nào để chuyển đổi.");
    const missingSource = jobs.filter((job) => !job.student.assets[0]);
    if (missingSource.length)
      throw new Error(`${missingSource.length} sinh viên thiếu ảnh gốc.`);

    const existingOutfitJobs = await prisma.generationJob.count({
      where: { campaignId, batchId: { not: batchId }, slot: { not: JobSlot.BANNER } },
    });
    if (existingOutfitJobs)
      throw new Error(`Đợt này đã có ${existingOutfitJobs} job ghép áo khác; dừng để tránh trùng.`);

    const gownTemplates = await prisma.asset.count({
      where: { campaignId, role: AssetRole.GRADUATION_TEMPLATE },
    });
    if (gownTemplates !== 1)
      throw new Error(`Cần đúng một mẫu lễ phục; hiện có ${gownTemplates}.`);

    const at = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.campaign.update({
        where: { id: campaignId },
        data: { graduationPrompt: prompt },
      });
      await tx.generationBatch.update({
        where: { id: batchId },
        data: {
          name: "Lô ghép áo 1",
          kind: BatchKind.OUTFIT,
          status: BatchStatus.READY,
          totalJobs: jobs.length,
          completedJobs: 0,
          failedJobs: 0,
        },
      });
      for (const job of jobs) {
        await tx.generationJob.update({
          where: { id: job.id },
          data: {
            slot: JobSlot.OUTFIT_GRADUATION,
            sourceAssetId: job.student.assets[0].id,
            prompt,
            status: GenerationStatus.DRAFT,
            mediaId: null,
            outputPath: null,
            autoCheckResult: null,
            error: null,
            attempt: 0,
            assignedTo: null,
            lockExpiresAt: null,
          },
        });
      }
      await tx.auditLog.createMany({
        data: [
          {
            actor: "system:batch-conversion",
            action: "outfits.batch_converted",
            entityType: "generation_batch",
            entityId: batchId,
            metadata: {
              fromKind: "BANNER",
              toKind: "OUTFIT",
              slot: "OUTFIT_GRADUATION",
              jobs: jobs.length,
              promptSource: "archiveprompt.md:thay đồ",
              pose: "crossed arms",
              genderPresentation: "source-image",
            },
            createdAt: at,
          },
          {
            actor: "system:batch-conversion",
            action: "outfits.prompt_configured",
            entityType: "campaign",
            entityId: campaignId,
            metadata: {
              promptSource: "archiveprompt.md:thay đồ",
              pose: "crossed arms",
              genderPresentation: "source-image",
            },
            createdAt: at,
          },
        ],
      });
    }, { maxWait: 10_000, timeout: 60_000 });

    console.log(JSON.stringify({ convertedJobs: jobs.length, promptCharacters: prompt.length }));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
