require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  const cid = 'cmsx2lrrh01imk54k3g8inqbo';

  const batches = await prisma.generationBatch.findMany({
    where: { campaignId: cid },
    include: {
      jobs: {
        select: {
          id: true,
          status: true,
          student: {
            select: {
              studentCode: true,
              fullName: true,
              className: true,
              photoEditPreference: true
            }
          }
        }
      }
    },
    orderBy: { createdAt: 'asc' }
  });

  console.log('=== DANH SACH CAC LO TRONG CAMPAIGN ===');
  batches.forEach((b, idx) => {
    const statuses = {};
    b.jobs.forEach(j => { statuses[j.status] = (statuses[j.status] || 0) + 1; });
    console.log(`\nLo ${idx + 1}: ${b.name} (ID: ${b.id})`);
    console.log(`  - Trang thai lo: ${b.status}`);
    console.log(`  - Tong so sinh vien trong lo: ${b.jobs.length}`);
    console.log(`  - Trang thai cac job:`, statuses);
  });
}

main().catch(console.error).finally(() => prisma.$disconnect());
