import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const campaigns = await prisma.campaign.findMany({
    include: {
      _count: {
        select: { jobs: true, students: true }
      }
    }
  });
  console.log("Campaigns in DB:", JSON.stringify(campaigns, null, 2));

  for (const c of campaigns) {
    const counts = await prisma.generationJob.groupBy({
      by: ["status"],
      where: { campaignId: c.id },
      _count: true,
    });
    console.log(`Campaign ${c.id} (${c.name}) status counts:`, JSON.stringify(counts, null, 2));
  }

  await prisma.$disconnect();
}

main().catch(console.error);
