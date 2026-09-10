import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const counts = await prisma.generationJob.groupBy({
    by: ["status"],
    _count: true,
  });
  console.log("STATUS COUNTS:", JSON.stringify(counts, null, 2));

  const recent = await prisma.generationJob.findMany({
    take: 10,
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      status: true,
      error: true,
      provider: true,
      updatedAt: true,
      outputPath: true,
      outputs: true,
      student: { select: { fullName: true, studentCode: true } },
    },
  });
  console.log("RECENT JOBS:", JSON.stringify(recent, null, 2));

  const cutoutAssets = await prisma.derivedAsset.count({
    where: { role: "CUTOUT" },
  });
  console.log("CUTOUT DERIVED ASSETS COUNT:", cutoutAssets);

  await prisma.$disconnect();
}

main().catch(console.error);
