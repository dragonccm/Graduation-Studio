import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const counts = await prisma.generationJob.groupBy({
    by: ["status"],
    _count: true,
  });
  console.log("ALL STATUS COUNTS:", JSON.stringify(counts, null, 2));

  const recent = await prisma.generationJob.findMany({
    orderBy: { updatedAt: "desc" },
    take: 10,
    select: {
      id: true,
      status: true,
      updatedAt: true,
      error: true,
      provider: true,
      student: { select: { fullName: true, studentCode: true } },
    },
  });
  console.log("RECENT 10 JOBS:", JSON.stringify(recent, null, 2));

  const pendingOrQueued = await prisma.generationJob.findMany({
    where: {
      status: { notIn: ["APPROVED", "REJECTED"] },
    },
    select: {
      id: true,
      status: true,
      updatedAt: true,
      error: true,
      student: { select: { fullName: true, studentCode: true } },
    },
  });
  console.log(`PENDING/QUEUED (${pendingOrQueued.length} jobs):`, JSON.stringify(pendingOrQueued, null, 2));

  await prisma.$disconnect();
}

main().catch(console.error);
