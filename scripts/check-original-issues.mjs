import { PrismaClient } from "@prisma/client";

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
          reviews: { orderBy: { createdAt: "desc" } },
        },
      },
    },
  });

  let originalUsedCount = 0;
  const issues = [];

  for (const st of students) {
    const job = st.jobs[0];
    if (!job) continue;

    const uploadedAsset = st.assets.find((a) => a.origin === "UPLOADED");
    const synthesizedAsset = st.assets.find((a) => a.origin === "SYNTHESIZED" && a.role === "GRADUATION");
    const sourceCutoutAsset = st.assets.find((a) => a.origin === "SYNTHESIZED" && a.sourceAssetId);

    const isOriginalChoice =
      synthesizedAsset?.classifiedBy === "reviewer:original" ||
      job.outputPath === uploadedAsset?.path ||
      (synthesizedAsset && uploadedAsset && synthesizedAsset.path === uploadedAsset.path);

    if (isOriginalChoice) {
      originalUsedCount++;
      const generatedOutputs = job.outputs.filter((o) => o.kind === "GENERATED");
      const cutoutOutputs = job.outputs.filter((o) => o.kind === "CUTOUT");

      // Check if job still has AI outputs in outputs array
      const hasAiOutput = job.outputs.some((o) => o.path.includes("outfits/outfit_graduation") || o.path.includes("cutouts/"));

      issues.push({
        code: st.studentCode,
        name: st.fullName,
        jobOutputPath: job.outputPath,
        uploadedPath: uploadedAsset?.path,
        sourceCutoutPath: sourceCutoutAsset?.path,
        outputs: job.outputs.map((o) => `${o.kind}: ${o.path}`),
        hasAiOutput,
      });
    }
  }

  console.log(`Total students with "Dùng ảnh gốc": ${originalUsedCount}`);
  console.log(`Sample of students with "Dùng ảnh gốc":`, JSON.stringify(issues.slice(0, 10), null, 2));

  await prisma.$disconnect();
}

main().catch(console.error);
