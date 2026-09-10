import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const jobs = await prisma.generationJob.findMany({
    where: {
      status: { notIn: ["APPROVED"] },
    },
    include: {
      student: true,
      outputs: true,
      reviews: { orderBy: { createdAt: "desc" } },
    },
  });

  console.log(`Found ${jobs.length} non-approved jobs:`);
  for (const j of jobs) {
    console.log(`\n- Student: ${j.student.fullName} (${j.student.studentCode}) | Status: ${j.status} | Error: ${j.error}`);
    console.log(`  Reviews (${j.reviews.length}):`);
    for (const r of j.reviews) {
      console.log(`    - Decision: ${r.decision}, Reason: ${r.reason}, At: ${r.createdAt}`);
    }
  }

  await prisma.$disconnect();
}

main().catch(console.error);
