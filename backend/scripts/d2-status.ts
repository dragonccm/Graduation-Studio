import { JobSlot, PrismaClient } from "@prisma/client";

const p = new PrismaClient();
const CAMPAIGN = "cmsekjbyv001jk50kefyfeqwc";

async function main() {
  const rows = await p.generationJob.groupBy({
    by: ["status"],
    where: { campaignId: CAMPAIGN, slot: JobSlot.OUTFIT_GRADUATION },
    _count: true,
  });
  console.log("d2 statuses:", rows);
}

main()
  .catch(console.error)
  .finally(() => p.$disconnect());
