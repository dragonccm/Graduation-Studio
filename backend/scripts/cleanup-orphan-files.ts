/**
 * Dọn file thừa trong kho ảnh.
 *
 * Mỗi lần nhập bổ sung, tải lại gói, hay xóa job đều có thể để lại file không
 * còn bản ghi nào trỏ tới. Chúng vô hình trên giao diện nhưng vẫn ăn ổ đĩa và
 * gây nhầm khi soi thư mục. Script quét kho ảnh, đối chiếu với mọi đường dẫn
 * đang được tham chiếu trong CSDL, rồi xóa phần mồ côi.
 *
 * Được tham chiếu = xuất hiện ở Asset.path, GenerationOutput.path, hoặc
 * GenerationJob.outputPath.
 *
 * An toàn: mặc định chỉ liệt kê. Bỏ qua file mới tạo dưới 1 giờ (có thể đang
 * được ghi dở), và bỏ qua thư mục exports/ (gói bàn giao đã xuất cho người dùng).
 *
 * Chạy thử:  npx tsx scripts/cleanup-orphan-files.ts
 * Xóa thật:  thêm --apply
 * Xem cả file mới: thêm --min-age-minutes 0
 */
import { readdir, stat, unlink } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { PrismaClient } from "@prisma/client";
import { config } from "dotenv";
import { resolve } from "node:path";
import { resolveUploadsRoot } from "../src/common/storage/storage-path";

config({ path: resolve(process.cwd(), "..", ".env") });

const arg = (name: string, fallback?: string) => {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
};

/** Thư mục không đụng tới: gói bàn giao và file log của máy chủ. */
const SKIP_DIRS = new Set(["exports", "source-packages"]);
const SKIP_EXTENSIONS = new Set([".log"]);

async function* walk(dir: string, root: string): AsyncGenerator<string> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      yield* walk(full, root);
    } else if (
      // File ẩn như .gitkeep giữ chỗ cho thư mục trong git, không phải rác.
      !entry.name.startsWith(".") &&
      !SKIP_EXTENSIONS.has(entry.name.slice(entry.name.lastIndexOf(".")))
    )
      yield full;
  }
}

/**
 * Gói đã xuất (exports/, source-packages/) không nằm trong CSDL nên không tính
 * là mồ côi, nhưng xuất lại nhiều lần thì mỗi lần đẻ thêm một file vài GB y hệt
 * nhau. Giữ lại bản mới nhất của mỗi loại gói, dọn các bản cũ.
 */
async function cleanStalePackages(root: string, keep: number, apply: boolean) {
  const campaigns = await readdir(root, { withFileTypes: true }).catch(() => []);
  let removed = 0;
  let freed = 0;
  for (const campaign of campaigns) {
    if (!campaign.isDirectory()) continue;
    for (const folder of ["exports", "source-packages"]) {
      const dir = join(root, campaign.name, folder);
      const files = await readdir(dir).catch(() => []);
      // Tên gói dạng <loại>-<dấu thời gian>.zip; gom theo <loại>.
      const groups = new Map<string, Array<{ name: string; time: number }>>();
      for (const name of files) {
        const match = name.match(/^(.*)-(\d{10,})\.zip$/);
        if (!match) continue;
        const list = groups.get(match[1]) ?? [];
        list.push({ name, time: Number(match[2]) });
        groups.set(match[1], list);
      }
      for (const [label, list] of groups) {
        if (list.length <= keep) continue;
        const stale = list.sort((a, b) => b.time - a.time).slice(keep);
        for (const file of stale) {
          const full = join(dir, file.name);
          const info = await stat(full).catch(() => null);
          console.log(
            `  ${apply ? "xóa" : "sẽ xóa"} ${folder}/${file.name} (${((info?.size ?? 0) / 1024 / 1024 / 1024).toFixed(1)} GB, gói "${label}" bản cũ)`,
          );
          if (apply && (await unlink(full).then(() => true).catch(() => false))) {
            removed += 1;
            freed += info?.size ?? 0;
          } else if (!apply) {
            removed += 1;
            freed += info?.size ?? 0;
          }
        }
      }
    }
  }
  return { removed, freed };
}

async function main() {
  const apply = process.argv.includes("--apply");
  const minAgeMinutes = Number(arg("min-age-minutes", "60"));
  const prisma = new PrismaClient();
  const root = resolveUploadsRoot(process.env.STORAGE_ROOT);
  const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);
  try {
    // Gói cũ dọn trước vì đây thường là phần chiếm ổ đĩa lớn nhất.
    const keep = Number(arg("keep-packages", "1"));
    console.log(`Gói đã xuất (giữ lại ${keep} bản mới nhất mỗi loại):`);
    const packages = await cleanStalePackages(root, keep, apply);
    console.log(
      packages.removed
        ? `  ${apply ? "đã dọn" : "sẽ dọn"} ${packages.removed} gói cũ, ${mb(packages.freed)} MB\n`
        : "  không có gói cũ nào cần dọn\n",
    );

    const referenced = new Set<string>();
    const add = (path?: string | null) => {
      if (path) referenced.add(path.split(/[\\/]/).join("/"));
    };
    for (const row of await prisma.asset.findMany({ select: { path: true } }))
      add(row.path);
    for (const row of await prisma.generationOutput.findMany({
      select: { path: true },
    }))
      add(row.path);
    for (const row of await prisma.generationJob.findMany({
      select: { outputPath: true },
      where: { outputPath: { not: null } },
    }))
      add(row.outputPath);
    console.log(`Kho ảnh   : ${root}`);
    console.log(`Đang được tham chiếu: ${referenced.size} đường dẫn`);

    const cutoff = Date.now() - minAgeMinutes * 60 * 1000;
    let scanned = 0;
    let orphanBytes = 0;
    let skippedNew = 0;
    const orphans: string[] = [];
    for await (const full of walk(root, root)) {
      scanned += 1;
      const rel = relative(root, full).split(sep).join("/");
      if (referenced.has(rel)) continue;
      const info = await stat(full).catch(() => null);
      if (!info) continue;
      if (info.mtimeMs > cutoff) {
        skippedNew += 1;
        continue;
      }
      orphans.push(full);
      orphanBytes += info.size;
    }
    console.log(`Đã quét   : ${scanned} file`);
    console.log(
      `File mồ côi: ${orphans.length} (${mb(orphanBytes)} MB)` +
        (skippedNew ? ` | bỏ qua ${skippedNew} file mới dưới ${minAgeMinutes} phút` : ""),
    );
    if (!orphans.length) return;
    // Gom theo thư mục đợt: rác của đợt đã xóa khác hẳn rác của đợt đang chạy,
    // người vận hành cần thấy rõ trước khi đồng ý xóa.
    const groups = new Map<string, { count: number; bytes: number }>();
    for (const path of orphans) {
      const key = relative(root, path).split(sep)[0];
      const info = await stat(path).catch(() => null);
      const entry = groups.get(key) ?? { count: 0, bytes: 0 };
      entry.count += 1;
      entry.bytes += info?.size ?? 0;
      groups.set(key, entry);
    }
    const live = new Set(
      (await prisma.campaign.findMany({ select: { id: true } })).map((c) => c.id),
    );
    console.log("Theo đợt:");
    for (const [key, value] of [...groups].sort((a, b) => b[1].bytes - a[1].bytes))
      console.log(
        `  ${key}  ${value.count} file  ${mb(value.bytes)} MB  ${live.has(key) ? "(đợt ĐANG DÙNG)" : "(đợt đã xóa)"}`,
      );
    // File mồ côi của đợt ĐANG DÙNG có thể là ảnh vừa gỡ khỏi lô nhưng còn muốn
    // giữ lại. Phải nói rõ ý định mới xóa chúng.
    const includeLive = process.argv.includes("--include-live");
    const target = includeLive
      ? orphans
      : orphans.filter((path) => !live.has(relative(root, path).split(sep)[0]));
    const held = orphans.length - target.length;
    if (held)
      console.log(
        `\nGiữ lại ${held} file thuộc đợt đang dùng (thêm --include-live nếu muốn xóa cả chúng).`,
      );
    if (!apply) {
      console.log(
        `\n--- CHẠY THỬ, KHÔNG XÓA GÌ. Sẽ xóa ${target.length} file khi thêm --apply ---`,
      );
      return;
    }
    let removed = 0;
    let freed = 0;
    for (const path of target) {
      const info = await stat(path).catch(() => null);
      if (await unlink(path).then(() => true).catch(() => false)) {
        removed += 1;
        freed += info?.size ?? 0;
      }
    }
    console.log(`\nĐã xóa ${removed}/${target.length} file, giải phóng ${mb(freed)} MB.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
