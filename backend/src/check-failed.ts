import * as dotenv from 'dotenv';
import { resolve } from 'path';
dotenv.config({ path: resolve(__dirname, '../../.env') });
dotenv.config({ path: resolve(__dirname, '../.env') });

import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function main() {
  const failedJobs = await prisma.generationJob.findMany({
    where: { status: 'FAILED' },
    select: { id: true, error: true, mediaId: true, updatedAt: true, student: { select: { studentCode: true, fullName: true } } },
    take: 100,
    orderBy: { updatedAt: 'desc' }
  });
  console.log('Failed jobs total in DB sample:', failedJobs.length);
  const errorMap: Record<string, number> = {};
  for (const j of failedJobs) {
    const err = j.error || 'Unknown error';
    errorMap[err] = (errorMap[err] || 0) + 1;
  }
  console.log('\n--- ERROR SUMMARY MAP ---');
  console.log(JSON.stringify(errorMap, null, 2));

  console.log('\n--- RECENT 10 FAILED JOBS ---');
  for (const j of failedJobs.slice(0, 10)) {
    console.log(`[${j.id.slice(0,8)}] ${j.student?.fullName} (${j.student?.studentCode}) -> ${j.error}`);
  }
}

main().catch(console.error).finally(() => prisma.$disconnect());
