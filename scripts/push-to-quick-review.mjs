import { PrismaClient, GenerationStatus, BatchStatus } from "@prisma/client";
import sharp from "sharp";
import { resolve } from "node:path";
import { copyFileSync, existsSync } from "node:fs";

const prisma = new PrismaClient();

async function main() {
  const targetCodes = ["224827", "220689"];

  for (const code of targetCodes) {
    const student = await prisma.student.findFirst({
      where: { studentCode: code },
      include: {
        assets: true,
        jobs: {
          include: { outputs: true },
          take: 1,
        },
      },
    });
    if (!student || !student.jobs[0]) continue;

    const job = student.jobs[0];
    const sourceAsset = student.assets.find((a) => a.origin === "UPLOADED") || student.assets[0];
    const cutoutAsset = student.assets.find((a) => a.origin === "SYNTHESIZED") || sourceAsset;

    console.log(`Setting up ${student.fullName} (${code}) with original photo into Quick Review...`);

    // Clean any prior reviews
    await prisma.review.deleteMany({
      where: { jobId: job.id },
    });

    // Make sure outputs point to source and cutout
    const sourcePath = resolve("uploads", sourceAsset.path);
    const cutoutPath = resolve("uploads", cutoutAsset.path);

    const sMeta = await sharp(sourcePath).metadata();
    const cMeta = await sharp(cutoutPath).metadata();

    // Delete existing outputs and re-create clean ones pointing to original source + cutout
    await prisma.generationOutput.deleteMany({
      where: { jobId: job.id },
    });

    await prisma.generationOutput.createMany({
      data: [
        {
          jobId: job.id,
          kind: "GENERATED",
          path: sourceAsset.path,
          mimeType: sourceAsset.mimeType,
          width: sMeta.width || 1024,
          height: sMeta.height || 1536,
          size: sourceAsset.size,
          checksum: `src-${job.id}`,
        },
        {
          jobId: job.id,
          kind: "CUTOUT",
          path: cutoutAsset.path,
          mimeType: cutoutAsset.mimeType,
          width: cMeta.width || 600,
          height: cMeta.height || 900,
          size: cutoutAsset.size,
          checksum: `cut-${job.id}`,
        },
      ],
    });

    // Set job status to REVIEW_REQUIRED
    await prisma.generationJob.update({
      where: { id: job.id },
      data: {
        status: GenerationStatus.REVIEW_REQUIRED,
        error: null,
        assignedTo: null,
        lockExpiresAt: null,
      },
    });

    console.log(`✅ ${student.fullName} (${code}) is now in REVIEW_REQUIRED with original photo!`);
  }

  // Ensure batches are not PAUSED
  await prisma.generationBatch.updateMany({
    where: { name: { in: ["Lô ghép lễ phục 3", "Lô ghép lễ phục 4"] } },
    data: { status: BatchStatus.PROCESSING },
  });

  const finalCounts = await prisma.generationJob.groupBy({
    by: ["status"],
    _count: true,
  });
  console.log("\nSTATUS COUNTS:", JSON.stringify(finalCounts, null, 2));

  await prisma.$disconnect();
}

main().catch(console.error);
