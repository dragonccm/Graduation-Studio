import { PrismaClient, GenerationStatus, ReviewDecision } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const targetCodes = ["224827", "220689"];

  for (const code of targetCodes) {
    const student = await prisma.student.findFirst({
      where: { studentCode: code },
      include: {
        jobs: {
          include: { outputs: true },
          take: 1,
        },
      },
    });
    if (!student || !student.jobs[0]) continue;

    const job = student.jobs[0];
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

    // Update job status to APPROVED
    await prisma.generationJob.update({
      where: { id: job.id },
      data: {
        status: GenerationStatus.APPROVED,
        error: null,
      },
    });

    console.log(`✅ Approved ${student.fullName} (${code})!`);
  }

  // Check batch stats
  const campaign = await prisma.campaign.findFirst({
    include: {
      batches: {
        include: {
          jobs: true,
        },
      },
    },
  });

  console.log("\n==========================================");
  console.log("🏆 FINAL BATCH PROGRESS:");
  for (const b of campaign?.batches || []) {
    const total = b.jobs.length;
    const approved = b.jobs.filter((j) => j.status === "APPROVED").length;
    console.log(`- ${b.name}: ${approved}/${total} (${Math.round((approved / total) * 100)}%)`);
  }

  const finalCounts = await prisma.generationJob.groupBy({
    by: ["status"],
    _count: true,
  });
  console.log("\nTOTAL 619 JOBS STATUS COUNTS:", JSON.stringify(finalCounts, null, 2));
  console.log("==========================================");

  await prisma.$disconnect();
}

main().catch(console.error);
