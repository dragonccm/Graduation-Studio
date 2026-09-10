import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const campaign = await prisma.campaign.findFirst({
    include: {
      assets: true,
    },
  });
  console.log("Campaign Assets:", JSON.stringify(campaign?.assets, null, 2));
  await prisma.$disconnect();
}

main().catch(console.error);
