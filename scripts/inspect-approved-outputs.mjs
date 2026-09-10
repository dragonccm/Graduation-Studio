import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  // Find all approved jobs
  const approvedJobs = await prisma.generationJob.findMany({
    where: { status: "APPROVED" },
    include: {
      outputs: { orderBy: { createdAt: "desc" } },
      sourceAsset: true,
      student: {
        include: {
          assets: true,
        },
      },
      reviews: { orderBy: { createdAt: "desc" } },
    },
  });

  console.log(`Total approved jobs: ${approvedJobs.length}`);

  let diffCount = 0;
  for (const job of approvedJobs) {
    const outputs = job.outputs;
    const source = job.sourceAsset;
    const synthesizedAsset = job.student.assets.find(
      (a) => a.origin === "SYNTHESIZED" && a.role === "GRADUATION"
    );
    const uploadedAsset = job.student.assets.find(
      (a) => a.origin === "UPLOADED"
    );

    // Check if there are multiple outputs or if synthesized asset is original
    const latestOutput = outputs[0];
    const isOriginalPath = latestOutput && uploadedAsset && latestOutput.path === uploadedAsset.path;
    
    // Check reviews
    const lastReview = job.reviews[0];

    if (outputs.length > 2 || (synthesizedAsset && uploadedAsset && synthesizedAsset.path === uploadedAsset.path)) {
      console.log(`Student ${job.student.studentCode} (${job.student.fullName}):`);
      console.log(`  Job outputPath: ${job.outputPath}`);
      console.log(`  Outputs (${outputs.length}):`, outputs.map(o => `${o.kind}: ${o.path}`));
      console.log(`  Source asset: ${source?.path}`);
      console.log(`  Synthesized asset: ${synthesizedAsset?.path} (classifiedBy: ${synthesizedAsset?.classifiedBy})`);
      console.log(`  Uploaded asset: ${uploadedAsset?.path}`);
      diffCount++;
    }
  }

  console.log(`Found ${diffCount} interesting students.`);

  await prisma.$disconnect();
}

main().catch(console.error);
