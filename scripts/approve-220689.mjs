import { PrismaClient, GenerationStatus, ReviewDecision, BatchStatus } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const jobId = "cmsx2o2ns05sek54kzt2tujrx";

  const job = await prisma.generationJob.findUnique({
    where: { id: jobId },
    include: { outputs: true, student: true },
  });

  if (job) {
    const output = job.outputs.find((o) => o.kind === "GENERATED") || job.outputs[0];
    if (output) {
      await prisma.review.create({
        data: {
          jobId: job.id,
          outputId: output.id,
          decision: ReviewDecision.APPROVED,
          reviewer: "admin",
          reason: "Approved final graduation outfit",
        },
      });
    }

    await prisma.generationJob.update({
      where: { id: jobId },
      data: {
        status: GenerationStatus.APPROVED,
        error: null,
      },
    });
    console.log(`✅ Approved ${job.student.fullName} (220689)!`);
  }

  // Sync batch 4
  const batch4 = await prisma.generationBatch.findFirst({
    where: { name: "Lô ghép lễ phục 4" },
    include: { jobs: true },
  });

  if (batch4) {
    const completed = batch4.jobs.filter((j) => j.status === "APPROVED").length;
    await prisma.generationBatch.update({
      where: { id: batch4.id },
      data: {
        totalJobs: batch4.jobs.length,
        completedJobs: completed,
        failedJobs: 0,
        status: BatchStatus.COMPLETED,
      },
    });
    console.log(`Batch 4: ${completed}/${batch4.jobs.length} -> Status: COMPLETED`);
  }

  const allJobs = await prisma.generationJob.groupBy({
    by: ["status"],
    _count: true,
  });
  console.log("\nALL JOBS STATUS:", JSON.stringify(allJobs, null, 2));

  await prisma.$disconnect();
}

main().catch(console.error);
