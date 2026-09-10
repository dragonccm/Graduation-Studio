import { PrismaClient, GenerationStatus, OutputKind } from "@prisma/client";
import { Queue } from "bullmq";

const prisma = new PrismaClient();
const queue = new Queue("cutout", {
  connection: { host: "192.168.186.233", port: 6379 },
});

async function main() {
  const pendingGenerations = await prisma.generationJob.findMany({
    where: { status: GenerationStatus.CUTOUT_PROCESSING },
    select: { id: true, batchId: true, student: { select: { studentCode: true } } },
  });

  console.log(`Found ${pendingGenerations.length} jobs in CUTOUT_PROCESSING`);

  for (const gen of pendingGenerations) {
    const jobId = `cutout-${gen.id}`;
    const existing = await queue.getJob(jobId);
    if (existing) {
      await existing.remove();
    }
    await queue.add(
      "cutout",
      { generationId: gen.id, batchId: gen.batchId },
      {
        jobId,
        priority: 1,
        lifo: true,
        attempts: 2,
      },
    );
    console.log(`Pushed high-priority cutout job for ${gen.student.studentCode} (${gen.id})`);
  }

  await queue.close();
  await prisma.$disconnect();
}

main().catch(console.error);
