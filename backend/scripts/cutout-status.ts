import { GenerationStatus, JobSlot, OutputKind, PrismaClient } from "@prisma/client";

const p = new PrismaClient();

async function main() {
  const camps = await p.campaign.findMany({ select: { id: true, name: true } });
  for (const c of camps) {
    const total = await p.generationJob.count({
      where: { campaignId: c.id, slot: JobSlot.OUTFIT_GRADUATION },
    });
    const need = await p.generationJob.count({
      where: {
        campaignId: c.id,
        slot: JobSlot.OUTFIT_GRADUATION,
        outputs: { some: { kind: OutputKind.GENERATED } },
        NOT: { outputs: { some: { kind: OutputKind.CUTOUT } } },
      },
    });
    const processing = await p.generationJob.count({
      where: { campaignId: c.id, status: GenerationStatus.CUTOUT_PROCESSING },
    });
    const withCutout = await p.generationJob.count({
      where: {
        campaignId: c.id,
        slot: JobSlot.OUTFIT_GRADUATION,
        outputs: { some: { kind: OutputKind.CUTOUT } },
      },
    });
    const review = await p.generationJob.count({
      where: {
        campaignId: c.id,
        slot: JobSlot.OUTFIT_GRADUATION,
        status: { in: [GenerationStatus.REVIEW_REQUIRED, GenerationStatus.SUSPICIOUS] },
      },
    });
    console.log(JSON.stringify({ name: c.name, id: c.id, total, need, processing, withCutout, review }));
  }
}

main()
  .catch(console.error)
  .finally(() => p.$disconnect());
