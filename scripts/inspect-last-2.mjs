import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const counts = await prisma.generationJob.groupBy({
    by: ["status"],
    _count: true,
  });
  console.log("STATUS COUNTS:", JSON.stringify(counts, null, 2));

  const remaining = await prisma.generationJob.findMany({
    where: {
      status: { notIn: ["APPROVED"] },
    },
    include: {
      student: { include: { assets: true } },
      outputs: true,
    },
  });

  console.log(`\nFound ${remaining.length} remaining jobs:`);
  for (const j of remaining) {
    console.log(`\n- Job ID: ${j.id} | Student: ${j.student.fullName} (${j.student.studentCode}) | Status: ${j.status} | Error: ${j.error}`);
    for (const o of j.outputs) {
      console.log(`    - Output: ${o.kind} -> ${o.path}`);
    }
  }

  await prisma.$disconnect();
}

main().catch(console.error);
