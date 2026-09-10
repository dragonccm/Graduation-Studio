import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const counts = await prisma.generationJob.groupBy({
    by: ["batchId", "status"],
    _count: { _all: true },
  });
  console.log("Job status by batch:", JSON.stringify(counts, null, 2));

  await prisma.$disconnect();
}

main().catch(console.error);
