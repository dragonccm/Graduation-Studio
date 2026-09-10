import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const counts = await prisma.generationJob.groupBy({
    by: ["status"],
    _count: true,
  });
  console.log("STATUS COUNTS:", JSON.stringify(counts, null, 2));

  const errorJobs = await prisma.generationJob.findMany({
    where: { error: { not: null } },
    take: 20,
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      status: true,
      error: true,
      provider: true,
      updatedAt: true,
      student: { select: { fullName: true, studentCode: true } },
    },
  });
  console.log("SAMPLE ERROR JOBS:", JSON.stringify(errorJobs, null, 2));

  // Count distinct errors
  const allErrors = await prisma.generationJob.findMany({
    where: { error: { not: null } },
    select: { error: true },
  });
  const errorMap = {};
  for (const e of allErrors) {
    const key = e.error ? e.error.slice(0, 120) : "empty";
    errorMap[key] = (errorMap[key] || 0) + 1;
  }
  console.log("ERROR SUMMARY:", JSON.stringify(errorMap, null, 2));

  await prisma.$disconnect();
}

main().catch(console.error);
