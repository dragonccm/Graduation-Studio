/**
 * Tách sinh viên Y khoa ra khỏi luồng ghép lễ phục.
 *
 * Y khoa đi luồng BANNER; các ngành còn lại đi luồng GHÉP LỄ PHỤC. Script này
 * dọn phần đã lọt nhầm: gỡ job lễ phục của sinh viên Y khoa khỏi hàng đợi và
 * khỏi lô, rồi chỉnh lại số đếm của lô.
 *
 * Chỉ xoá bản ghi trong CSDL — file ảnh trên đĩa được giữ nguyên, nên vẫn lấy
 * lại được nếu cần. Job đang chạy dở được để yên, chạy lại script sau là dọn nốt.
 *
 * Chạy thử:  npx tsx scripts/separate-medicine-from-outfit.ts --campaign <id>
 * Dọn thật:  thêm --apply
 */
import { BatchStatus, GenerationStatus, JobSlot, PrismaClient } from "@prisma/client";
import { Queue } from "bullmq";
import { config } from "dotenv";
import { resolve } from "node:path";
import { isBannerOnlyStudent } from "../src/modules/outfits/outfit.types";

config({ path: resolve(process.cwd(), "..", ".env") });

function arg(name: string, fallback?: string) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const SETTLED: GenerationStatus[] = [
  GenerationStatus.REVIEW_REQUIRED,
  GenerationStatus.SUSPICIOUS,
  GenerationStatus.APPROVED,
  GenerationStatus.REJECTED,
];

async function main() {
  const campaignId = arg("campaign");
  const apply = process.argv.includes("--apply");
  if (!campaignId) throw new Error("Thiếu --campaign <id đợt>.");

  const prisma = new PrismaClient();
  const queue = new Queue("image-generation", {
    connection: {
      host: process.env.REDIS_HOST ?? "127.0.0.1",
      port: Number(process.env.REDIS_PORT ?? 6379),
    },
  });
  try {
    const jobs = await prisma.generationJob.findMany({
      where: { campaignId, slot: { not: JobSlot.BANNER } },
      select: {
        id: true,
        status: true,
        batchId: true,
        student: { select: { studentCode: true, className: true, major: true } },
        outputs: { select: { id: true } },
      },
    });
    const wrong = jobs.filter((job) => isBannerOnlyStudent(job.student));
    const withImage = wrong.filter((job) => job.outputs.length);
    console.log(`Đợt      : ${campaignId}`);
    console.log(`Job lễ phục: ${jobs.length} | thuộc Y khoa (sai luồng): ${wrong.length}`);
    console.log(`  trong đó đã có ảnh: ${withImage.length} (file trên đĩa được giữ)`);
    const byStatus = new Map<string, number>();
    wrong.forEach((job) => byStatus.set(job.status, (byStatus.get(job.status) ?? 0) + 1));
    console.log("  theo trạng thái:", [...byStatus].map(([k, v]) => `${k}=${v}`).join(" "));
    if (!wrong.length) return;
    if (!apply) {
      console.log("\n--- CHẠY THỬ, KHÔNG XOÁ GÌ (thêm --apply để dọn thật) ---");
      wrong.slice(0, 8).forEach((job) =>
        console.log(`  ${job.student.studentCode} ${job.student.className} ${job.status}`),
      );
      if (wrong.length > 8) console.log(`  … và ${wrong.length - 8} job nữa`);
      return;
    }

    let removed = 0;
    let running = 0;
    const batchIds = new Set<string>();
    for (const job of wrong) {
      const queued = await queue.getJob(`generation-${job.id}`);
      const state = queued ? ((await queued.getState()) as string) : null;
      if (state === "active") {
        running += 1;
        continue;
      }
      if (queued) await queued.remove();
      await prisma.generationJob.delete({ where: { id: job.id } });
      batchIds.add(job.batchId);
      removed += 1;
    }

    // Lô vừa mất job thì tổng số và số đếm phải khớp lại, nếu không tiến độ sai.
    for (const batchId of batchIds) {
      const total = await prisma.generationJob.count({ where: { batchId } });
      const completed = await prisma.generationJob.count({
        where: { batchId, status: { in: SETTLED } },
      });
      const failed = await prisma.generationJob.count({
        where: { batchId, status: GenerationStatus.FAILED },
      });
      const done = completed + failed >= total;
      await prisma.generationBatch.update({
        where: { id: batchId },
        data: {
          totalJobs: total,
          completedJobs: completed,
          failedJobs: failed,
          status: done
            ? failed > 0
              ? BatchStatus.FAILED
              : BatchStatus.COMPLETED
            : BatchStatus.PROCESSING,
        },
      });
    }
    console.log(
      `\nXong. Gỡ ${removed} job Y khoa khỏi luồng lễ phục, bỏ qua ${running} job đang chạy dở.`,
    );
    if (running)
      console.log("Chạy lại script sau khi các job đó xong để dọn nốt.");
  } finally {
    await queue.close();
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
