import { PrismaClient, GenerationStatus } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const targetCodes = ["224827", "220689", "223336"];

  for (const code of targetCodes) {
    const student = await prisma.student.findFirst({
      where: { studentCode: code },
      include: { jobs: true },
    });
    if (!student || !student.jobs[0]) continue;

    await prisma.generationJob.update({
      where: { id: student.jobs[0].id },
      data: {
        status: GenerationStatus.REVIEW_REQUIRED,
        error: null,
        assignedTo: null,
        lockExpiresAt: null,
      },
    });
    console.log(`Updated ${student.fullName} (${code}) to REVIEW_REQUIRED.`);
  }

  const finalCounts = await prisma.generationJob.groupBy({
    by: ["status"],
    _count: true,
  });
  console.log("STATUS COUNTS:", JSON.stringify(finalCounts, null, 2));

  await prisma.$disconnect();
}

main().catch(console.error);
