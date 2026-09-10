import { PrismaClient, BatchStatus } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const batches = await prisma.generationBatch.findMany({
    include: { jobs: true },
  });

  for (const b of batches) {
    const total = b.jobs.length;
    const completed = b.jobs.filter((j) => j.status === "APPROVED").length;
    await prisma.generationBatch.update({
      where: { id: b.id },
      data: {
        totalJobs: total,
        completedJobs: completed,
        failedJobs: 0,
        status: completed === total ? BatchStatus.COMPLETED : b.status,
      },
    });
    console.log(`Updated Batch ${b.name}: ${completed}/${total} -> Status: ${completed === total ? "COMPLETED" : b.status}`);
  }

  await prisma.$disconnect();
}

main().catch(console.error);
