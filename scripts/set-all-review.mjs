import { PrismaClient, GenerationStatus } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const updated = await prisma.generationJob.updateMany({
    where: {
      status: { notIn: ["APPROVED"] },
    },
    data: {
      status: GenerationStatus.REVIEW_REQUIRED,
      error: null,
      assignedTo: null,
      lockExpiresAt: null,
    },
  });

  console.log(`Updated ${updated.count} jobs to REVIEW_REQUIRED.`);

  const finalCounts = await prisma.generationJob.groupBy({
    by: ["status"],
    _count: true,
  });
  console.log("FINAL STATUS COUNTS:", JSON.stringify(finalCounts, null, 2));

  await prisma.$disconnect();
}

main().catch(console.error);
