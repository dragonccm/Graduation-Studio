import { PrismaClient, GenerationStatus } from "@prisma/client";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const prisma = new PrismaClient();

async function main() {
  const jobs = await prisma.generationJob.findMany({
    where: {
      status: { notIn: ["APPROVED"] },
    },
    include: {
      student: true,
      outputs: { orderBy: { createdAt: "desc" } },
    },
  });

  console.log(`Checking ${jobs.length} non-approved jobs...`);
  let readyForReview = 0;
  let missingOutputs = 0;

  for (const j of jobs) {
    const hasGenerated = j.outputs.some((o) => o.kind === "GENERATED" && existsSync(resolve("uploads", o.path)));
    const hasCutout = j.outputs.some((o) => o.kind === "CUTOUT" && existsSync(resolve("uploads", o.path)));

    if (hasGenerated || hasCutout) {
      console.log(`- Job ${j.id} (${j.student.fullName} - ${j.student.studentCode}): ✅ HAS OUTPUTS! Moving to REVIEW_REQUIRED`);
      await prisma.generationJob.update({
        where: { id: j.id },
        data: { status: GenerationStatus.REVIEW_REQUIRED, error: null },
      });
      readyForReview++;
    } else {
      console.log(`- Job ${j.id} (${j.student.fullName} - ${j.student.studentCode}): ❌ Missing outputs`);
      missingOutputs++;
    }
  }

  console.log(`\nSUMMARY: ${readyForReview} moved to REVIEW_REQUIRED, ${missingOutputs} missing outputs.`);
  await prisma.$disconnect();
}

main().catch(console.error);
