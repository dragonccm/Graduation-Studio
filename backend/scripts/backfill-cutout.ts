/**
 * Backfill cutout — mặc định chỉ đợt đang làm (d2).
 * CAMPAIGN_ID=... node --env-file=.env node_modules/tsx/dist/cli.mjs backend/scripts/backfill-cutout.ts
 */
import { JobSlot, OutputKind, PrismaClient } from "@prisma/client";

const API = process.env.STUDIO_API_URL ?? "http://127.0.0.1:3001/api";
const CAMPAIGN_ID =
  process.env.CAMPAIGN_ID?.trim() || "cmsekjbyv001jk50kefyfeqwc";
const prisma = new PrismaClient();

async function main() {
  const jobs = await prisma.generationJob.findMany({
    where: {
      campaignId: CAMPAIGN_ID,
      slot: JobSlot.OUTFIT_GRADUATION,
      outputs: { some: { kind: OutputKind.GENERATED } },
      NOT: { outputs: { some: { kind: OutputKind.CUTOUT } } },
    },
    select: {
      id: true,
      status: true,
      student: { select: { studentCode: true, fullName: true } },
    },
    orderBy: { updatedAt: "asc" },
  });

  console.log(`Campaign ${CAMPAIGN_ID}`);
  console.log(`Cần tách nền: ${jobs.length} job`);
  if (!jobs.length) return;

  let ok = 0;
  let fail = 0;
  for (const [i, job] of jobs.entries()) {
    const label = `${i + 1}/${jobs.length} ${job.student.studentCode} ${job.student.fullName} [${job.status}]`;
    try {
      const res = await fetch(`${API}/generations/${job.id}/cutout/retry`, {
        method: "POST",
      });
      const body = await res.text();
      if (!res.ok) {
        fail += 1;
        console.error(`FAIL ${label}: HTTP ${res.status} ${body}`);
        continue;
      }
      ok += 1;
      console.log(`OK   ${label}`);
    } catch (error) {
      fail += 1;
      console.error(
        `FAIL ${label}:`,
        error instanceof Error ? error.message : error,
      );
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  console.log(`\nĐã xếp hàng: ${ok} ok, ${fail} lỗi.`);
  console.log("Worker concurrency=2, ~2–3s/ảnh → khoảng 1–2 phút cho cả lô 48.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
