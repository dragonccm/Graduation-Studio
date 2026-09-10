import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const batch4 = await prisma.generationBatch.findFirst({
    where: { name: "Lô ghép lễ phục 4" },
    include: {
      jobs: {
        include: {
          student: true,
        },
      },
    },
  });

  console.log(`Batch 4 jobs:`);
  for (const j of batch4?.jobs || []) {
    console.log(`- Job ${j.id} | Student: ${j.student.fullName} (${j.student.studentCode}) | Status: ${j.status}`);
  }

  await prisma.$disconnect();
}

main().catch(console.error);
