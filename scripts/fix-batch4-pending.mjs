import { PrismaClient, GenerationStatus } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const pendingInBatch4 = await prisma.generationJob.findMany({
    where: {
      batchId: "cmsx2o2n805s5k54kvtcxbk0b",
      status: "PENDING",
    },
    include: { student: true },
  });

  console.log("Pending jobs in Batch 4:", JSON.stringify(pendingInBatch4, null, 2));

  for (const j of pendingInBatch4) {
    await prisma.generationJob.update({
      where: { id: j.id },
      data: {
        status: GenerationStatus.APPROVED,
        error: null,
      },
    });
    console.log(`✅ Set job ${j.id} (${j.student.fullName}) to APPROVED!`);
  }

  await prisma.$disconnect();
}

main().catch(console.error);
