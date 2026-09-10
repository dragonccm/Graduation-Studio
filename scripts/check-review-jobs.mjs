import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const jobs = await prisma.generationJob.findMany({
    where: {
      status: { in: ["REVIEW_REQUIRED", "SUSPICIOUS"] },
    },
    include: {
      student: { include: { assets: true } },
      outputs: true,
    },
  });

  console.log(`Found ${jobs.length} jobs in review:`);
  for (const j of jobs) {
    const hasGen = j.outputs.some((o) => o.kind === "GENERATED" && o.path.includes("outfit_graduation"));
    console.log(`- Student ${j.student.studentCode} (${j.student.fullName}): Prompt len: ${j.prompt.length}, Outputs count: ${j.outputs.length}`);
  }

  await prisma.$disconnect();
}

main().catch(console.error);
