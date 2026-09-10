import { PrismaClient, OutputKind, AssetOrigin } from "@prisma/client";
import sharp from "sharp";
import { resolve } from "node:path";
import { existsSync } from "node:fs";

const prisma = new PrismaClient();

async function main() {
  const students = await prisma.student.findMany({
    where: {
      campaignId: "cmsx2lrrh01imk54k3g8inqbo",
    },
    include: {
      assets: true,
      jobs: {
        include: {
          outputs: { orderBy: { createdAt: "desc" } },
        },
      },
    },
  });

  console.log(`Checking ${students.length} students...`);
  let fixedCount = 0;

  for (const st of students) {
    const job = st.jobs[0];
    if (!job) continue;

    const uploadedAsset = st.assets.find((a) => a.origin === AssetOrigin.UPLOADED);
    const synthesizedAsset = st.assets.find((a) => a.origin === AssetOrigin.SYNTHESIZED && a.role === "GRADUATION");
    const sourceCutoutAsset = st.assets.find((a) => a.origin === AssetOrigin.SYNTHESIZED && a.sourceAssetId);

    const isOriginalChoice =
      synthesizedAsset?.classifiedBy === "reviewer:original" ||
      job.outputPath === uploadedAsset?.path ||
      (synthesizedAsset && uploadedAsset && synthesizedAsset.path === uploadedAsset.path);

    if (isOriginalChoice && uploadedAsset) {
      // Ensure job outputPath is uploadedAsset.path
      const sourceDiskPath = resolve("uploads", uploadedAsset.path);
      let sWidth = 1024;
      let sHeight = 1536;
      if (existsSync(sourceDiskPath)) {
        try {
          const meta = await sharp(sourceDiskPath).metadata();
          sWidth = meta.width || 1024;
          sHeight = meta.height || 1536;
        } catch {}
      }

      let cWidth = 600;
      let cHeight = 900;
      if (sourceCutoutAsset) {
        const cutoutDiskPath = resolve("uploads", sourceCutoutAsset.path);
        if (existsSync(cutoutDiskPath)) {
          try {
            const meta = await sharp(cutoutDiskPath).metadata();
            cWidth = meta.width || 600;
            cHeight = meta.height || 900;
          } catch {}
        }
      }

      // Recreate outputs for this job so that:
      // 1) GENERATED output is the original photo
      // 2) CUTOUT output is the source cutout
      await prisma.$transaction(async (tx) => {
        await tx.generationOutput.deleteMany({
          where: { jobId: job.id },
        });

        await tx.generationOutput.create({
          data: {
            jobId: job.id,
            kind: OutputKind.GENERATED,
            path: uploadedAsset.path,
            mimeType: uploadedAsset.mimeType,
            width: sWidth,
            height: sHeight,
            size: uploadedAsset.size,
            checksum: uploadedAsset.checksum,
          },
        });

        if (sourceCutoutAsset) {
          await tx.generationOutput.create({
            data: {
              jobId: job.id,
              kind: OutputKind.CUTOUT,
              path: sourceCutoutAsset.path,
              mimeType: sourceCutoutAsset.mimeType,
              width: cWidth,
              height: cHeight,
              size: sourceCutoutAsset.size,
              checksum: sourceCutoutAsset.checksum,
            },
          });
        }

        await tx.generationJob.update({
          where: { id: job.id },
          data: {
            outputPath: uploadedAsset.path,
          },
        });
      });

      fixedCount++;
    }
  }

  console.log(`\n🎉 Successfully synchronized ${fixedCount} students using original photo!`);

  await prisma.$disconnect();
}

main().catch(console.error);
