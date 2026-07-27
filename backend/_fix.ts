import { PrismaClient } from '@prisma/client';
import sharp from 'sharp';
import fs from 'node:fs'; import path from 'node:path';
async function main() {
  const p = new PrismaClient();
  const root = path.resolve('..', 'uploads');
  const cid = 'cmru54w1403ijk53w1efcg620';
  // Job da "dung anh goc": co asset promote classifiedBy reviewer:original
  const origAssets = await p.asset.findMany({ where: { campaignId: cid, classifiedBy: 'reviewer:original' }, select: { studentId: true, path: true } });
  console.log('So job da "dung anh goc":', origAssets.length);
  let fixed = 0, skipped = 0; const errs: string[] = [];
  for (const a of origAssets) {
    const job = await p.generationJob.findFirst({ where: { campaignId: cid, studentId: a.studentId, slot: { not: 'BANNER' as const } }, include: { outputs: { orderBy: { createdAt: 'desc' }, take: 1 }, sourceAsset: true } });
    if (!job?.sourceAsset) { skipped++; continue; }
    if (job.outputs[0]?.path === job.sourceAsset.path) { skipped++; continue; } // da vá
    try {
      const buf = fs.readFileSync(path.join(root, job.sourceAsset.path));
      const meta = await sharp(buf).metadata();
      if (!meta.width || !meta.height) { errs.push(`${a.studentId}: khong doc duoc kich thuoc`); continue; }
      await p.$transaction([
        p.generationOutput.create({ data: { jobId: job.id, path: job.sourceAsset.path, mimeType: job.sourceAsset.mimeType, size: job.sourceAsset.size, checksum: job.sourceAsset.checksum, width: meta.width, height: meta.height } }),
        p.generationJob.update({ where: { id: job.id }, data: { outputPath: job.sourceAsset.path } }),
      ]);
      fixed++;
    } catch (e) { errs.push(`${a.studentId}: ${(e as Error).message.slice(0, 60)}`); }
  }
  console.log('Da va (output -> anh goc):', fixed, '| bo qua (da dung/khong co goc):', skipped, '| loi:', errs.length);
  if (errs.length) console.log(errs.slice(0, 10).join('\n'));
  await p.$disconnect();
}
main().catch(e => { console.error(e); process.exit(1); });
