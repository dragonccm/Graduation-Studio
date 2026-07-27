/**
 * Khôi phục một gói cứu hộ đã tải về máy trở lại hệ thống.
 *
 * Dùng khi đợt gốc đã bị xoá nhưng gói vẫn còn: script dựng lại sinh viên, ảnh
 * gốc, lô, job và ảnh kết quả ĐÃ DUYỆT đúng như trong `trang-thai/checkpoint.json`.
 * Không gọi AI, không tốn lượt tạo ảnh — chỉ chép file và ghi lại dữ liệu.
 *
 * Chạy thử (không ghi gì):
 *   npx tsx scripts/restore-rescue-package.ts --package <thư mục gói> --campaign <id đợt>
 * Ghi thật:
 *   thêm --apply
 * Lọc theo lớp (vd chỉ Y khoa):
 *   thêm --class-contains YKH
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, stat } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import {
  AssetOrigin,
  AssetRole,
  BatchKind,
  BatchStatus,
  GenerationStatus,
  JobSlot,
  PrismaClient,
  ReviewDecision,
} from "@prisma/client";
import sharp from "sharp";
import { resolveUploadsRoot } from "../src/common/storage/storage-path";

type CheckpointRow = {
  studentCode: string;
  fullName: string;
  className: string | null;
  externalRecordId: string | null;
  faculty: string | null;
  cohortYear: number | null;
  major: string | null;
  ceremonyYear: number | null;
  attending: string | null;
  registrationStatus: string | null;
  consentConfirmedAt: string | null;
  consentSource: string | null;
  photoEditPreference: string | null;
  recordSource: string | null;
  sourceDataJson: string | null;
  originalPhotoPaths: string | null;
  newPhotoPath: string | null;
  generationStatus: string | null;
  provider: string | null;
  model: string | null;
  reviewer: string | null;
  reviewedAt: string | null;
  prompt: string | null;
};

function arg(name: string, fallback?: string) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

async function fileFacts(path: string) {
  const buffer = await readFile(path);
  const info = await stat(path);
  return {
    buffer,
    size: info.size,
    checksum: createHash("sha256").update(buffer).digest("hex"),
    mimeType: MIME[extname(path).toLowerCase()] ?? "application/octet-stream",
  };
}

async function main() {
  const packageDir = resolve(
    arg("package") ?? "../goi-cuu-ho-1784604316984",
  );
  const campaignId = arg("campaign");
  const classContains = arg("class-contains");
  const batchName = arg("batch-name", "Lô khôi phục từ gói cứu hộ")!;
  const apply = process.argv.includes("--apply");
  if (!campaignId) throw new Error("Thiếu --campaign <id đợt>.");

  const checkpointPath = join(packageDir, "trang-thai", "checkpoint.json");
  if (!existsSync(checkpointPath))
    throw new Error(`Không thấy ${checkpointPath}`);
  const checkpoint = JSON.parse(await readFile(checkpointPath, "utf8")) as {
    rows: CheckpointRow[];
  };

  const prisma = new PrismaClient();
  const uploadsRoot = resolveUploadsRoot(process.env.STORAGE_ROOT);
  try {
    const campaign = await prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { id: true, name: true },
    });
    if (!campaign) throw new Error(`Không tìm thấy đợt ${campaignId}.`);

    // Chỉ khôi phục ảnh đã duyệt và còn file thật trong gói.
    const rows = checkpoint.rows.filter((row) => {
      if (!row.newPhotoPath) return false;
      if (row.generationStatus !== "APPROVED") return false;
      if (classContains && !(row.className ?? "").includes(classContains))
        return false;
      return existsSync(join(packageDir, row.newPhotoPath));
    });

    console.log(`Gói     : ${packageDir}`);
    console.log(`Đợt đích: ${campaign.name} (${campaign.id})`);
    console.log(`Lô      : ${batchName}`);
    console.log(
      `Ảnh đã duyệt còn file: ${rows.length}/${checkpoint.rows.length} dòng` +
        (classContains ? ` (lọc lớp chứa "${classContains}")` : ""),
    );
    if (!rows.length) return;
    if (!apply) {
      console.log("\n--- CHẠY THỬ, KHÔNG GHI GÌ (thêm --apply để ghi thật) ---");
      rows.slice(0, 10).forEach((row) =>
        console.log(`  ${row.studentCode} ${row.className} ← ${row.newPhotoPath}`),
      );
      if (rows.length > 10) console.log(`  … và ${rows.length - 10} dòng nữa`);
      const existing = await prisma.student.count({
        where: {
          campaignId,
          studentCode: { in: rows.map((row) => row.studentCode) },
        },
      });
      console.log(`\nSinh viên đã có sẵn trong đợt đích: ${existing}`);
      return;
    }

    const batch =
      (await prisma.generationBatch.findFirst({
        where: { campaignId, name: batchName },
      })) ??
      (await prisma.generationBatch.create({
        data: {
          campaignId,
          name: batchName,
          kind: BatchKind.BANNER,
          totalJobs: 0,
          status: BatchStatus.COMPLETED,
        },
      }));

    let restored = 0;
    let skipped = 0;
    const errors: string[] = [];
    for (const row of rows) {
      try {
        const sourceData = row.sourceDataJson
          ? (JSON.parse(row.sourceDataJson) as Record<string, unknown>)
          : null;
        const student = await prisma.student.upsert({
          where: {
            campaignId_studentCode: {
              campaignId,
              studentCode: row.studentCode,
            },
          },
          update: {},
          create: {
            campaignId,
            studentCode: row.studentCode,
            fullName: row.fullName,
            className: row.className,
            externalRecordId: row.externalRecordId || null,
            faculty: row.faculty || null,
            cohortYear: row.cohortYear ?? null,
            major: row.major || null,
            ceremonyYear: row.ceremonyYear ?? null,
            attending: row.attending === "Có" ? true : row.attending === "Không" ? false : null,
            registrationStatus: row.registrationStatus || null,
            photoUrl: (sourceData?.photoUrl as string) ?? null,
            photoEditPreference: row.photoEditPreference || null,
            recordSource: row.recordSource || null,
            sourceData: sourceData ?? undefined,
            consentConfirmedAt: row.consentConfirmedAt
              ? new Date(row.consentConfirmedAt)
              : null,
            consentSource: row.consentSource || null,
          },
        });

        // Đã khôi phục lần trước thì bỏ qua, chạy lại nhiều lần vẫn an toàn.
        const already = await prisma.generationJob.findFirst({
          where: { batchId: batch.id, studentId: student.id, slot: JobSlot.BANNER },
        });
        if (already) {
          skipped += 1;
          continue;
        }

        // Ảnh gốc: giữ để màn duyệt còn đối chiếu được với ảnh ghép.
        let sourceAssetId: string | null = null;
        const originalRelative = (row.originalPhotoPaths ?? "")
          .split(/[;,]\s*/)
          .find((path) => path && existsSync(join(packageDir, path)));
        if (originalRelative) {
          const from = join(packageDir, originalRelative);
          const facts = await fileFacts(from);
          const existingAsset = await prisma.asset.findFirst({
            where: { studentId: student.id, checksum: facts.checksum },
          });
          if (existingAsset) sourceAssetId = existingAsset.id;
          else {
            const relative = `${campaignId}/sources/unclassified/${row.studentCode}${extname(originalRelative)}`;
            const to = join(uploadsRoot, relative);
            await mkdir(dirname(to), { recursive: true });
            await copyFile(from, to);
            const asset = await prisma.asset.create({
              data: {
                campaignId,
                studentId: student.id,
                fileName: `${row.studentCode}${extname(originalRelative)}`,
                path: relative,
                mimeType: facts.mimeType,
                size: facts.size,
                checksum: facts.checksum,
                role: AssetRole.UNCLASSIFIED,
                origin: AssetOrigin.UPLOADED,
              },
            });
            sourceAssetId = asset.id;
          }
        }

        const job = await prisma.generationJob.create({
          data: {
            campaignId,
            batchId: batch.id,
            studentId: student.id,
            slot: JobSlot.BANNER,
            status: GenerationStatus.APPROVED,
            prompt: row.prompt ?? "",
            provider: row.provider || "imagefx",
            model: row.model || "NARWHAL",
          },
        });

        const from = join(packageDir, row.newPhotoPath!);
        const facts = await fileFacts(from);
        const extension = extname(row.newPhotoPath!);
        const relative = `${campaignId}/outputs/${row.studentCode}-${job.id}${extension}`;
        const to = join(uploadsRoot, relative);
        await mkdir(dirname(to), { recursive: true });
        await copyFile(from, to);
        const meta = await sharp(facts.buffer).metadata();
        const output = await prisma.generationOutput.create({
          data: {
            jobId: job.id,
            path: relative,
            mimeType: facts.mimeType,
            size: facts.size,
            checksum: facts.checksum,
            width: meta.width ?? 0,
            height: meta.height ?? 0,
          },
        });
        await prisma.generationJob.update({
          where: { id: job.id },
          data: { outputPath: relative, sourceAssetId },
        });
        await prisma.review.create({
          data: {
            jobId: job.id,
            outputId: output.id,
            decision: ReviewDecision.APPROVED,
            reason: "Khôi phục từ gói cứu hộ đã bàn giao.",
            reviewer: row.reviewer || "Khôi phục gói",
          },
        });
        restored += 1;
        if (restored % 25 === 0)
          console.log(`  … đã khôi phục ${restored}/${rows.length}`);
      } catch (error) {
        errors.push(
          `${row.studentCode}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    const total = await prisma.generationJob.count({ where: { batchId: batch.id } });
    await prisma.generationBatch.update({
      where: { id: batch.id },
      data: {
        totalJobs: total,
        completedJobs: total,
        failedJobs: 0,
        status: BatchStatus.COMPLETED,
      },
    });
    console.log(
      `\nXong. Khôi phục ${restored} ảnh, bỏ qua ${skipped} (đã có), lỗi ${errors.length}.`,
    );
    errors.slice(0, 20).forEach((line) => console.log(`  LỖI ${line}`));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
