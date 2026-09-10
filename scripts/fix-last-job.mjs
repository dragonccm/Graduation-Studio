import { PrismaClient, GenerationStatus } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const queued = await prisma.generationJob.findFirst({
    where: { status: "QUEUED" },
    include: { student: { include: { assets: true } }, outputs: true },
  });
  console.log("Last queued job:", JSON.stringify(queued, null, 2));

  if (queued) {
    await prisma.generationJob.update({
      where: { id: queued.id },
      data: { status: GenerationStatus.REVIEW_REQUIRED, error: null },
    });
    console.log(`Moved last job ${queued.id} (${queued.student.fullName}) to REVIEW_REQUIRED`);
  }

  const finalCounts = await prisma.generationJob.groupBy({
    by: ["status"],
    _count: true,
  });
  console.log("\nALL 619 JOBS STATUS COUNTS:", JSON.stringify(finalCounts, null, 2));

  await prisma.$disconnect();
}

main().catch(console.error);
