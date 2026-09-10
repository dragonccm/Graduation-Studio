import * as dotenv from 'dotenv';
import { resolve } from 'path';
dotenv.config({ path: resolve(__dirname, '../../.env') });
dotenv.config({ path: resolve(__dirname, '../.env') });

import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function main() {
  const batches = await prisma.generationBatch.findMany({
    orderBy: { createdAt: 'asc' },
    select: { id: true, name: true, status: true, totalJobs: true, completedJobs: true, failedJobs: true }
  });
  console.table(batches);

  // Recalculate and update batch progress for all batches
  for (const b of batches) {
    const [completed, failed, total] = await Promise.all([
      prisma.generationJob.count({ where: { batchId: b.id, status: { in: ['REVIEW_REQUIRED', 'SUSPICIOUS', 'APPROVED', 'REJECTED', 'CUTOUT_PROCESSING'] } } }),
      prisma.generationJob.count({ where: { batchId: b.id, status: 'FAILED' } }),
      prisma.generationJob.count({ where: { batchId: b.id } }),
    ]);
    console.log(`Batch ${b.name}: DB stored (comp:${b.completedJobs}, fail:${b.failedJobs}, tot:${b.totalJobs}) | Real calc (comp:${completed}, fail:${failed}, tot:${total})`);
    await prisma.generationBatch.update({
      where: { id: b.id },
      data: { completedJobs: completed, failedJobs: failed, totalJobs: total }
    });
  }
  console.log('✅ Updated all batch stats in DB!');
}

main().catch(console.error).finally(() => prisma.$disconnect());
