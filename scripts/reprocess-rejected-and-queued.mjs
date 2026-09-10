import { PrismaClient, GenerationStatus } from "@prisma/client";
import { Queue } from "bullmq";

const prisma = new PrismaClient();
const queue = new Queue("image-generation", {
  connection: { host: "192.168.186.233", port: 6379 },
});

async function main() {
  const jobsToQueue = await prisma.generationJob.findMany({
    where: {
      status: { in: [GenerationStatus.REJECTED, GenerationStatus.FAILED, GenerationStatus.QUEUED] },
    },
    select: {
      id: true,
      batchId: true,
      status: true,
      student: { select: { fullName: true, studentCode: true } },
    },
  });

  console.log(`Found ${jobsToQueue.length} jobs to ensure queued`);

  for (const job of jobsToQueue) {
    await prisma.generationJob.update({
      where: { id: job.id },
      data: { status: GenerationStatus.QUEUED, mediaId: null, error: null },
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
        jobId: `${queueJobId}-${Date.now()}`,
        attempts: 3,
        priority: 1,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: 1000,
        removeOnFail: 2000,
      },
    );

    console.log(`Pushed to generation queue: ${job.student.fullName} (${job.student.studentCode})`);
  }

  await queue.close();
  await prisma.$disconnect();
}

main().catch(console.error);
