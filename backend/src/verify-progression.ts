import * as dotenv from 'dotenv';
import { resolve } from 'path';
dotenv.config({ path: resolve(__dirname, '../../.env') });
dotenv.config({ path: resolve(__dirname, '../.env') });

import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function main() {
  const latestDone = await prisma.generationJob.findMany({
    where: { status: { in: ['REVIEW_REQUIRED', 'APPROVED'] } },
    take: 10,
    orderBy: { updatedAt: 'desc' },
    include: { student: true },
  });

  console.log(`\n========================================`);
  console.log(`--- 10 LATEST COMPLETED JOBS IN DB ---`);
  for (const j of latestDone) {
    console.log(`[Job ID: ${j.id.slice(0, 8)}] Student: ${j.student?.studentCode} (${j.student?.fullName}) | Status: ${j.status} | Finished At: ${j.updatedAt.toISOString()}`);
  }
}

main().catch(console.error).finally(() => prisma.$disconnect());
