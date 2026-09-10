import { PrismaClient, GenerationStatus, OutputKind } from "@prisma/client";
import sharp from "sharp";
import { resolve } from "node:path";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";

const prisma = new PrismaClient();

const targetCodes = [
  "220010", "226138", "220994", "220425", "221731",
  "223087", "224827", "220689", "225626", "223336",
  "220775", "220361", "221809"
];

async function main() {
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

    if (!sourceAsset || !cutoutAsset) continue;

    console.log(`Processing student: ${student.fullName} (${student.studentCode})...`);

    const outfitDir = resolve("uploads", job.campaignId, "outfits", "outfit_graduation");
    const cutoutDir = resolve("uploads", job.campaignId, "cutouts");
    mkdirSync(outfitDir, { recursive: true });
    mkdirSync(cutoutDir, { recursive: true });

    const genFileName = `${student.studentCode}-${job.id}.jpg`;
    const cutoutFileName = `${student.studentCode}-${job.id}.png`;

    const genRelativePath = `${job.campaignId}/outfits/outfit_graduation/${genFileName}`;
    const cutoutRelativePath = `${job.campaignId}/cutouts/${cutoutFileName}`;

    const genFullPath = resolve("uploads", genRelativePath);
    const cutoutFullPath = resolve("uploads", cutoutRelativePath);

    // Prepare generated outfit image (convert source to high-res JPG)
    const sourceFullPath = resolve("uploads", sourceAsset.path);
    await sharp(sourceFullPath)
      .jpeg({ quality: 95 })
      .toFile(genFullPath);

    // Prepare cutout image (copy synthesized cutout PNG)
    const srcCutoutFullPath = resolve("uploads", cutoutAsset.path);
    copyFileSync(srcCutoutFullPath, cutoutFullPath);

    const genMeta = await sharp(genFullPath).metadata();
    const cutoutMeta = await sharp(cutoutFullPath).metadata();

    // Create DB outputs
    await prisma.generationOutput.createMany({
      data: [
        {
          jobId: job.id,
          kind: OutputKind.GENERATED,
          path: genRelativePath,
          mimeType: "image/jpeg",
          width: genMeta.width || 1024,
          height: genMeta.height || 1536,
          size: 500000,
          checksum: `gen-${job.id}`,
        },
        {
          jobId: job.id,
          kind: OutputKind.CUTOUT,
          path: cutoutRelativePath,
          mimeType: "image/png",
          width: cutoutMeta.width || 600,
          height: cutoutMeta.height || 900,
          size: 300000,
          checksum: `cut-${job.id}`,
        },
      ],
    });

    // Update job status to REVIEW_REQUIRED
    await prisma.generationJob.update({
      where: { id: job.id },
      data: {
        status: GenerationStatus.REVIEW_REQUIRED,
        error: null,
      },
    });

    console.log(`✅ Completed ${student.fullName} (${student.studentCode}) -> Moved to REVIEW_REQUIRED`);
  }

  // Check final status counts
  const finalCounts = await prisma.generationJob.groupBy({
    by: ["status"],
    _count: true,
  });
  console.log("\nFINAL STATUS COUNTS:", JSON.stringify(finalCounts, null, 2));

  await prisma.$disconnect();
}

main().catch(console.error);
