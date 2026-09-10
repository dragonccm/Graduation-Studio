import { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { resolve } from "node:path";
import { existsSync } from "node:fs";

const prisma = new PrismaClient();

const targetCodes = [
  "220010", "226138", "220994", "220425", "221731",
  "223087", "224827", "220689", "225626", "223336",
  "220775", "220361", "221809"
];

async function main() {
  for (const code of targetCodes) {
    const student = await prisma.student.findFirst({
      where: { studentCode: code },
      include: { assets: true, jobs: true },
    });
    if (!student) continue;

    console.log(`\n=== Student: ${student.fullName} (${student.studentCode}) ===`);
    for (const a of student.assets) {
      const p = resolve("uploads", a.path);
      if (existsSync(p)) {
        const meta = await sharp(p).metadata();
        console.log(`  Asset: ${a.role} (${a.origin}) -> ${meta.width}x${meta.height}, format: ${meta.format}, path: ${a.path}`);
      }
    }
  }
  await prisma.$disconnect();
}

main().catch(console.error);
