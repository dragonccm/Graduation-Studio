import { PrismaClient } from "@prisma/client";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const prisma = new PrismaClient();

async function main() {
  const jobs = await prisma.generationJob.findMany({
    where: {
      status: { notIn: ["APPROVED"] },
    },
    include: {
      student: {
        include: {
          assets: true,
        },
      },
      outputs: true,
    },
  });

  console.log(`Inspecting ${jobs.length} remaining jobs:`);
  for (const j of jobs) {
    const student = j.student;
    console.log(`\n--- Student: ${student.fullName} (${student.studentCode}) | Job: ${j.id} | Status: ${j.status}`);
    console.log(`  Assets (${student.assets.length}):`);
    for (const a of student.assets) {
      const fullPath = resolve("uploads", a.path);
      console.log(`    - Role: ${a.role}, Origin: ${a.origin}, Path: ${a.path}, Exists: ${existsSync(fullPath)}`);
    }
    console.log(`  Outputs (${j.outputs.length}):`);
    for (const o of j.outputs) {
      const fullPath = resolve("uploads", o.path);
      console.log(`    - Kind: ${o.kind}, Path: ${o.path}, Exists: ${existsSync(fullPath)}`);
    }
  }

  await prisma.$disconnect();
}

main().catch(console.error);
