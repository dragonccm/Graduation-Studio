import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const jobs = await prisma.generationJob.findMany({
    where: {
      status: { notIn: ["APPROVED"] },
    },
    include: {
      student: {
        include: {
          assets: true,
        },
      },
      campaign: {
        include: {
          assets: true,
        },
      },
    },
  });

  console.log(`Found ${jobs.length} jobs to generate:`);
  for (const j of jobs) {
    console.log(`- Job ID: ${j.id}, Student: ${j.student.fullName} (${j.student.studentCode}), Status: ${j.status}`);
  }

  await prisma.$disconnect();
}

main().catch(console.error);
