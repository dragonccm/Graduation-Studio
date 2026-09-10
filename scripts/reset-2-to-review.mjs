import { PrismaClient, GenerationStatus } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const targetCodes = ["224827", "220689"];

  for (const code of targetCodes) {
    const student = await prisma.student.findFirst({
      where: { studentCode: code },
      include: { jobs: true },
    });
    if (!student || !student.jobs[0]) continue;

    const job = student.jobs[0];

    // Remove auto-approved review
    await prisma.review.deleteMany({
      where: {
        jobId: job.id,
        reviewer: "admin",
      },
    });

    // Reset status to REVIEW_REQUIRED
    await prisma.generationJob.update({
      where: { id: job.id },
      data: {
        status: GenerationStatus.REVIEW_REQUIRED,
        error: null,
        assignedTo: null,
        lockExpiresAt: null,
      },
    });

    console.log(`Reset ${student.fullName} (${code}) to REVIEW_REQUIRED!`);
  }

  const finalCounts = await prisma.generationJob.groupBy({
    by: ["status"],
    _count: true,
  });
  console.log("\nSTATUS COUNTS:", JSON.stringify(finalCounts, null, 2));

  await prisma.$disconnect();
}

main().catch(console.error);
