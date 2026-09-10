import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const s = await prisma.student.findFirst({
    where: { studentCode: "191521" },
    include: {
      jobs: { include: { outputs: true } },
    },
  });

  console.log(`${s.fullName} (${s.studentCode}):`);
  console.log("outputPath:", s.jobs[0]?.outputPath);
  console.log("outputs:", s.jobs[0]?.outputs.map((o) => `${o.kind}: ${o.path}`));

  await prisma.$disconnect();
}

main().catch(console.error);
