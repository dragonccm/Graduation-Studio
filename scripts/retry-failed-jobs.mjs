import { PrismaClient, GenerationStatus } from "@prisma/client";
import { Queue } from "bullmq";

const prisma = new PrismaClient();
const queue = new Queue("image-generation", {
  connection: { host: "192.168.186.233", port: 6379 },
});

async function main() {
  const failedJobs = await prisma.generationJob.findMany({
    where: {
      status: GenerationStatus.FAILED,
    },
    select: { id: true, batchId: true, student: { select: { fullName: true, studentCode: true } } },
  });

  console.log(`Found ${failedJobs.length} FAILED jobs to retry`);

  for (const job of failedJobs) {
    await prisma.generationJob.update({
      where: { id: job.id },
      data: { status: GenerationStatus.QUEUED, error: null },
    });

    const queueJobId = `generation-${job.id}`;
    try {
      const existing = await queue.getJob(queueJobId);
      if (existing) {
        await existing.remove().catch(() => {});
      }
    } catch {}

    await queue.add(
      "generate-outfit",
      { generationId: job.id, batchId: job.batchId },
      {
        jobId: queueJobId,
        attempts: 3,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: 1000,
        removeOnFail: 2000,
      },
    );

    console.log(`Re-queued FAILED job for ${job.student.fullName} (${job.student.studentCode})`);
  }

  await queue.close();
  await prisma.$disconnect();
}

main().catch(console.error);
