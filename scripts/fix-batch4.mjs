import { PrismaClient, BatchStatus } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  await prisma.generationBatch.updateMany({
    where: { name: "Lô ghép lễ phục 4" },
    data: {
      completedJobs: 19,
      totalJobs: 19,
      failedJobs: 0,
      status: BatchStatus.COMPLETED,
    },
  });

  const batches = await prisma.generationBatch.findMany();
  for (const b of batches) {
    console.log(`${b.name}: ${b.completedJobs}/${b.totalJobs} (${b.status})`);
  }

  await prisma.$disconnect();
}

main().catch(console.error);
