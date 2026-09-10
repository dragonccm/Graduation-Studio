import * as dotenv from 'dotenv';
import { resolve } from 'path';
dotenv.config({ path: resolve(__dirname, '../../.env') });
dotenv.config({ path: resolve(__dirname, '../.env') });

import { PrismaClient } from '@prisma/client';
import { Queue } from 'bullmq';

const prisma = new PrismaClient();

async function main() {
  console.log('========================================');
  console.log('--- FULL DIAGNOSTIC INSPECTION ---');

  const campaign = await prisma.campaign.findFirst({ orderBy: { createdAt: 'desc' } });
  if (!campaign) throw new Error('No campaign found');

  const counts = await prisma.generationJob.groupBy({
    by: ['status'],
    where: { campaignId: campaign.id },
    _count: { id: true },
  });
  console.log('\n--- PRISMA JOB STATUS COUNTS ---');
  console.table(counts.map(c => ({ status: c.status, count: c._count.id })));

  const queue = new Queue('image-generation', {
    connection: { host: '192.168.186.233', port: 6379 },
  });
  const qCounts = await queue.getJobCounts('active', 'completed', 'failed', 'delayed', 'waiting');
  console.log('\n--- REDIS BULLMQ QUEUE COUNTS ---');
  console.log(qCounts);

  const activePrisma = await prisma.generationJob.findMany({
    where: { campaignId: campaign.id, status: { in: ['PENDING', 'CREATING'] } },
    orderBy: { updatedAt: 'desc' },
    include: { student: true },
  });
  console.log(`\n--- PRISMA PENDING/CREATING JOBS (${activePrisma.length}) ---`);
  for (const j of activePrisma) {
    const elapsedSec = Math.round((Date.now() - new Date(j.updatedAt).getTime()) / 1000);
    console.log(`[Job ID: ${j.id.slice(0, 8)}] Student: ${j.student?.studentCode} (${j.student?.fullName}) | Status: ${j.status} | mediaId: ${j.mediaId || 'NONE'} | Elapsed: ${elapsedSec}s | Error: ${j.error || 'none'}`);
  }

  const recentlyUpdated = await prisma.generationJob.findMany({
    where: { campaignId: campaign.id },
    take: 10,
    orderBy: { updatedAt: 'desc' },
    include: { student: true },
  });
  console.log(`\n--- 10 MOST RECENTLY UPDATED JOBS IN DB ---`);
  for (const j of recentlyUpdated) {
    const elapsedSec = Math.round((Date.now() - new Date(j.updatedAt).getTime()) / 1000);
    console.log(`[Job ID: ${j.id.slice(0, 8)}] Student: ${j.student?.studentCode} (${j.student?.fullName}) | Status: ${j.status} | Updated: ${elapsedSec}s ago (${j.updatedAt.toISOString()})`);
  }

  await queue.close();
}

main().catch(console.error).finally(() => prisma.$disconnect());
