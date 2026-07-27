/**
 * Nhập bổ sung sinh viên từ biểu mẫu ảnh (Google Form) vào đúng luồng xử lý.
 *
 * Sinh viên điền sai mã, điền lộn tên vào ô mã số, hoặc gõ mã vào ô lớp thì hệ
 * thống không ghép được với hồ sơ đăng ký, nên rơi ra ngoài mọi lô. Script này
 * truy lại danh tính rồi đưa họ vào lô phù hợp:
 *
 *   1. Khớp mã số trong ô "Mã số sinh viên" với API đăng ký.
 *   2. Không được thì lấy mã/tên nhúng trong TÊN FILE trên Drive — Google Form
 *      luôn gắn tên người nộp vào cuối tên file.
 *   3. Vẫn không được thì khớp họ tên (không dấu, không phân biệt thứ tự chữ)
 *      cộng mã lớp.
 *
 * Ngành Y khoa vào luồng banner, các ngành còn lại vào luồng ghép lễ phục.
 * Ai chọn "giữ nguyên ảnh" thì ảnh gốc vào thẳng hàng duyệt, không chạy AI và
 * không tốn lượt tạo.
 *
 * Dọn rác: ảnh tải về được kiểm tra giải mã trước khi lưu, trùng nội dung
 * (theo checksum) thì dùng lại ảnh cũ, và mọi file đã ghi sẽ bị xóa nếu bước
 * sau đó hỏng — không để lại file mồ côi.
 *
 * Chạy thử:  npx tsx scripts/import-photo-form.ts --sheet <url csv> --outfit <id> --banner <id>
 * Nhập thật: thêm --apply
 */
import { createHash } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  AssetOrigin,
  AssetRole,
  BatchKind,
  BatchStatus,
  GenerationStatus,
  JobSlot,
  Prisma,
  PrismaClient,
} from "@prisma/client";
import { Queue } from "bullmq";
import { config } from "dotenv";
import { resolve } from "node:path";
import { checkImageIntegrity } from "../src/common/images/image-integrity";
import { resolveUploadsRoot } from "../src/common/storage/storage-path";
import {
  STANDALONE_GRADUATION_TRY_ON_PROMPT,
  buildDirectBannerPrompt,
  isBannerOnlyStudent,
} from "../src/modules/outfits/outfit.types";

config({ path: resolve(process.cwd(), "..", ".env") });

const arg = (name: string, fallback?: string) => {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
};

// ----------------------------------------------------------------- tiện ích

function parseCsv(text: string) {
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") field += char;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const norm = (value: string) =>
  (value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Khóa so tên bỏ qua thứ tự chữ: "My Nguyễn Thị Diễm" khớp "Nguyễn Thị Diễm My". */
const tokenKey = (value: string) =>
  norm(value).split(" ").filter(Boolean).sort().join(" ");

/** Header Content-Disposition trả byte UTF-8 nhưng fetch đọc như latin1. */
const fixMojibake = (value: string) => {
  try {
    return Buffer.from(value, "latin1").toString("utf8");
  } catch {
    return value;
  }
};

const MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
};

type ApiStudent = {
  id: string;
  student_id: string;
  full_name: string;
  lop: string;
  nganh: string;
  khoa: string;
  attend: boolean;
  status: string;
  photo_url: string | null;
  photo_edit_preference: string | null;
  [key: string]: unknown;
};

/**
 * Ảnh chụp hồ sơ API theo đúng cấu trúc luồng nhập chuẩn lưu vào `sourceData`.
 * Gói bàn giao đọc cột này để có email, số điện thoại, số vé, trạng thái EMS —
 * thiếu nó thì hàng của sinh viên nhập bổ sung sẽ trống hơn hẳn hàng khác.
 */
function toSourceData(record: ApiStudent) {
  const text = (value: unknown) =>
    typeof value === "string" || typeof value === "number"
      ? String(value).trim()
      : "";
  const bool = (value: unknown) =>
    value === true || value === "true" || value === 1 || value === "1";
  const year = Number(record.ceremony_year);
  const cohort = Number(record.khoa);
  return {
    externalRecordId: text(record.id),
    ticketNumber: text(record.ticket_number),
    studentCode: text(record.student_id),
    fullName: text(record.full_name),
    email: text(record.email),
    personalEmail: text(record.personal_email),
    emailVerified: bool(record.email_verified),
    joinAlumni: bool(record.join_alumni),
    phone: text(record.phone),
    className: text(record.lop),
    cohortYear: Number.isInteger(cohort) ? cohort : null,
    major: text(record.nganh),
    ceremonyYear: Number.isInteger(year) ? year : null,
    attending: record.attend === true || record.attend === "true",
    registrationStatus: text(record.status),
    photoUrl: text(record.photo_url),
    photoCrop: record.photo_crop ?? null,
    photoEditPreference: text(record.photo_edit_preference),
    recordSource: text(record.source),
    language: text(record.language),
    note: text(record.note),
    createdAt: text(record.created_at),
    updatedAt: text(record.updated_at),
    emsStatusCode: text(record.ems_status_code),
    emsStatusLabel: text(record.ems_status_label),
    emsDecisionNumber: text(record.ems_decision_number),
    emsStatusUpdatedAt: text(record.ems_status_updated_at),
  };
}

async function fetchApiStudents(): Promise<ApiStudent[]> {
  const endpoint = process.env.STUDENT_API_ENDPOINT_URL?.trim();
  const key = process.env.STUDENT_API_ENDPOINT_KEY?.trim();
  if (!endpoint || !key)
    throw new Error("Thiếu STUDENT_API_ENDPOINT_URL / STUDENT_API_ENDPOINT_KEY.");
  const items: ApiStudent[] = [];
  let page = 0;
  let total: number | null = null;
  while (page < 500) {
    const url = new URL(endpoint);
    url.searchParams.set("page", String(page));
    url.searchParams.set("page_size", "200");
    const response = await fetch(url, {
      headers: { accept: "application/json", "X-API-Key": key },
    });
    if (!response.ok)
      throw new Error(`API danh sách sinh viên trả ${response.status}.`);
    const body = (await response.json()) as {
      data?: ApiStudent[];
      total?: number;
    };
    const batch = body.data ?? [];
    total = body.total ?? total;
    items.push(...batch);
    if (!batch.length || (total !== null && items.length >= total)) break;
    page += 1;
  }
  return items;
}

const driveId = (link: string) => (link.match(/id=([^&]+)/) ?? [])[1] ?? "";

async function driveFileName(id: string) {
  try {
    const response = await fetch(
      `https://drive.google.com/uc?export=download&id=${id}`,
      { headers: { range: "bytes=0-0" } },
    );
    const disposition = response.headers.get("content-disposition") ?? "";
    return fixMojibake((disposition.match(/filename="?([^"]+)"?/) ?? [])[1] ?? "");
  } catch {
    return "";
  }
}

async function driveDownload(id: string) {
  const response = await fetch(
    `https://drive.google.com/uc?export=download&id=${id}`,
  );
  if (!response.ok) throw new Error(`Drive trả ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  const type = (response.headers.get("content-type") ?? "").split(";")[0];
  return { buffer, mimeType: type || "image/jpeg" };
}

// ------------------------------------------------------------------- chính

async function main() {
  const sheetUrl = arg("sheet");
  const outfitCampaignId = arg("outfit");
  const bannerCampaignId = arg("banner");
  const apply = process.argv.includes("--apply");
  if (!sheetUrl || !outfitCampaignId || !bannerCampaignId)
    throw new Error("Cần --sheet <url csv> --outfit <id đợt> --banner <id đợt>.");

  const prisma = new PrismaClient();
  const queue = new Queue("image-generation", {
    connection: {
      host: process.env.REDIS_HOST ?? "127.0.0.1",
      port: Number(process.env.REDIS_PORT ?? 6379),
    },
  });
  const uploadsRoot = resolveUploadsRoot(process.env.STORAGE_ROOT);
  /** File đã ghi trong lượt chạy này; hỏng giữa chừng thì xóa sạch. */
  const written: string[] = [];

  try {
    console.log("Đang tải biểu mẫu…");
    const csv = await fetch(sheetUrl).then((r) => r.text());
    const rows = parseCsv(csv);
    const body = rows.slice(1).filter((r) => r.length > 1 && r.some((c) => c.trim()));
    // Dòng đã có status là dòng đã xử lý xong; chỉ lấy phần còn treo.
    const pending = body
      .map((r) => ({
        code: (r[1] ?? "").trim(),
        className: (r[2] ?? "").trim(),
        link: (r[3] ?? "").trim(),
        consent: (r[5] ?? "").trim(),
        status: (r[6] ?? "").trim(),
      }))
      .filter((r) => !r.status && r.link);
    console.log(`Dòng còn treo: ${pending.length}/${body.length}`);

    console.log("Đang tải danh sách API…");
    const api = await fetchApiStudents();
    const byCode = new Map(
      api.map((a) => [String(a.student_id ?? "").trim(), a]),
    );
    const byName = new Map<string, ApiStudent[]>();
    for (const a of api) {
      const key = tokenKey(a.full_name);
      if (!byName.has(key)) byName.set(key, []);
      byName.get(key)!.push(a);
    }
    console.log(`API: ${api.length} hồ sơ.`);

    console.log("Đang đọc tên file trên Drive để truy danh tính…");
    const resolved: Array<{
      row: (typeof pending)[number];
      file: string;
      hit: ApiStudent | null;
      how: string;
    }> = [];
    const CONCURRENCY = 8;
    for (let i = 0; i < pending.length; i += CONCURRENCY) {
      await Promise.all(
        pending.slice(i, i + CONCURRENCY).map(async (row) => {
          const file = await driveFileName(driveId(row.link));
          const uploader = file.includes(" - ")
            ? file.slice(file.lastIndexOf(" - ") + 3).replace(/\.[a-z0-9]+$/i, "")
            : "";
          const codes = [
            (row.code.match(/\d{6,8}/) ?? [])[0],
            (row.className.match(/^\d{6,8}$/) ?? [])[0],
            ...(file.match(/\d{6,8}/g) ?? []),
          ].filter(Boolean) as string[];
          let hit: ApiStudent | null = null;
          let how = "";
          for (const code of codes)
            if (byCode.has(code)) {
              hit = byCode.get(code)!;
              how = "mã số";
              break;
            }
          // Khớp mã số vẫn phải có bằng chứng thứ hai khi lớp không trùng: mã gõ
          // sai một chữ số vẫn trúng hồ sơ của người khác.
          if (hit && norm(hit.lop) !== norm(row.className)) {
            const names = [row.code, uploader].map(tokenKey);
            if (!names.includes(tokenKey(hit.full_name))) {
              hit = null;
              how = "";
            } else how = "mã số + họ tên";
          }
          if (!hit)
            for (const candidate of [row.code, uploader]) {
              const list = byName.get(tokenKey(candidate)) ?? [];
              if (!list.length) continue;
              // CHỈ nhận khi cùng lớp. Khớp tên trần rất hay trúng nhầm người
              // trùng tên khác khóa, khác ngành — đã gặp 5 ca như vậy.
              const sameClass = list.filter(
                (x) => norm(x.lop) === norm(row.className),
              );
              if (sameClass.length === 1) {
                hit = sameClass[0];
                how = "họ tên + lớp";
                break;
              }
            }
          resolved.push({ row, file, hit, how });
        }),
      );
      process.stdout.write(
        `\r  ${Math.min(i + CONCURRENCY, pending.length)}/${pending.length}`,
      );
    }
    console.log();

    const found = resolved.filter((r) => r.hit);
    const lost = resolved.filter((r) => !r.hit);
    console.log(`Truy ra danh tính: ${found.length} | không truy ra: ${lost.length}`);

    // Xuất danh sách chưa truy ra để gửi khoa đối chiếu thủ công — đây là phần
    // duy nhất máy không tự quyết được.
    if (lost.length) {
      const csvOut = [
        "Mã đã điền,Lớp đã điền,Tên file trên Drive,Link ảnh",
        ...lost.map((r) =>
          [r.row.code, r.row.className, r.file, r.row.link]
            .map((v) => `"${String(v).replace(/"/g, '""')}"`)
            .join(","),
        ),
      ].join("\n");
      await writeFile(join(process.cwd(), "chua-truy-ra-danh-tinh.csv"), csvOut, "utf8");
      console.log("  → đã ghi chua-truy-ra-danh-tinh.csv để gửi khoa đối chiếu.");
    }

    // Lên kế hoạch trước khi ghi, để chạy thử cũng thấy đúng những gì sẽ xảy ra.
    const plan = found.map(({ row, hit, how }) => {
      const student = { major: hit!.nganh, className: hit!.lop };
      const banner = isBannerOnlyStudent(student);
      // Ưu tiên lựa chọn trên hệ đăng ký; hồ sơ chưa ghi thì theo biểu mẫu.
      const pref =
        hit!.photo_edit_preference ??
        (row.consent.includes("đồng ý") ? "allow_edit" : "keep_original");
      return {
        row,
        hit: hit!,
        how,
        campaignId: banner ? bannerCampaignId : outfitCampaignId,
        flow: banner ? ("banner" as const) : ("outfit" as const),
        useAi: pref === "allow_edit",
      };
    });
    const count = (f: (p: (typeof plan)[number]) => boolean) =>
      plan.filter(f).length;
    console.log(
      `  luồng lễ phục: ${count((p) => p.flow === "outfit")} (AI ${count((p) => p.flow === "outfit" && p.useAi)}, giữ ảnh gốc ${count((p) => p.flow === "outfit" && !p.useAi)})`,
    );
    console.log(
      `  luồng banner : ${count((p) => p.flow === "banner")} (AI ${count((p) => p.flow === "banner" && p.useAi)}, giữ ảnh gốc ${count((p) => p.flow === "banner" && !p.useAi)})`,
    );

    const already = await prisma.student.findMany({
      where: {
        OR: plan.map((p) => ({
          campaignId: p.campaignId,
          studentCode: p.hit.student_id,
        })),
      },
      select: { campaignId: true, studentCode: true, jobs: { select: { id: true } } },
    });
    const havingJob = new Set(
      already
        .filter((s) => s.jobs.length)
        .map((s) => `${s.campaignId}:${s.studentCode}`),
    );
    // Một sinh viên có thể nộp biểu mẫu nhiều lần; chỉ giữ lần nộp mới nhất để
    // không tạo hai job trùng cho cùng một người.
    const seen = new Set<string>();
    const todo = plan
      .filter((p) => !havingJob.has(`${p.campaignId}:${p.hit.student_id}`))
      .filter((p) => {
        const key = `${p.campaignId}:${p.hit.student_id}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    console.log(
      `  đã có ảnh trong lô, bỏ qua: ${plan.length - todo.length} | cần thêm: ${todo.length}`,
    );

    // Vá lại hồ sơ đã nhập từ lần chạy trước: bản ghi cũ có thể thiếu ảnh chụp
    // API nên hàng của họ trong gói bàn giao trống hơn hàng khác.
    if (apply) {
      let patched = 0;
      for (const p of plan) {
        const result = await prisma.student.updateMany({
          where: { campaignId: p.campaignId, studentCode: p.hit.student_id, sourceData: { equals: Prisma.DbNull } },
          data: { sourceData: toSourceData(p.hit) },
        });
        patched += result.count;
      }
      if (patched) console.log(`  vá thông tin API cho ${patched} hồ sơ đã nhập trước đó`);
    }

    if (!apply) {
      console.log("\n--- CHẠY THỬ, KHÔNG GHI GÌ (thêm --apply để nhập thật) ---");
      todo.slice(0, 15).forEach((p) =>
        console.log(
          `  ${p.hit.student_id} ${p.hit.full_name} (${p.hit.lop}) -> ${p.flow}${p.useAi ? " + AI" : " + ảnh gốc"}  [khớp bằng ${p.how}]`,
        ),
      );
      if (todo.length > 15) console.log(`  … và ${todo.length - 15} bạn nữa`);
      console.log("\nKhông truy ra danh tính (cần khoa xác minh):");
      lost.forEach((r) =>
        console.log(`  [${r.row.code}] lớp=${r.row.className} file="${r.file}"`),
      );
      return;
    }

    let done = 0;
    const errors: string[] = [];
    const aiJobs: Array<{ id: string; batchId: string; flow: string }> = [];
    for (const p of todo) {
      try {
        const code = p.hit.student_id;
        const student = await prisma.student.upsert({
          where: {
            campaignId_studentCode: { campaignId: p.campaignId, studentCode: code },
          },
          // Bổ sung ảnh chụp hồ sơ cho cả bản ghi đã tạo từ lần chạy trước.
          update: { sourceData: toSourceData(p.hit) },
          create: {
            sourceData: toSourceData(p.hit),
            campaignId: p.campaignId,
            studentCode: code,
            fullName: p.hit.full_name,
            className: p.hit.lop,
            major: p.hit.nganh,
            externalRecordId: p.hit.id,
            cohortYear: Number(p.hit.khoa) || null,
            ceremonyYear: 2026,
            attending: p.hit.attend,
            registrationStatus: p.hit.status,
            photoUrl: p.hit.photo_url,
            photoEditPreference: p.hit.photo_edit_preference,
            recordSource: "photo_form",
            consentConfirmedAt: new Date(),
            consentSource:
              "Biểu mẫu ảnh trình chiếu tốt nghiệp (nhập bổ sung, hồ sơ điền sai thông tin)",
          },
        });

        // Ảnh: lấy đúng ảnh sinh viên vừa nộp trên biểu mẫu.
        const { buffer, mimeType } = await driveDownload(driveId(p.row.link));
        const integrity = await checkImageIntegrity(buffer);
        if (!integrity.ok) {
          errors.push(`${code}: ${integrity.reason}`);
          continue;
        }
        const checksum = createHash("sha256").update(buffer).digest("hex");
        let asset = await prisma.asset.findFirst({
          where: { studentId: student.id, checksum },
        });
        if (!asset) {
          const extension = MIME_EXT[mimeType] ?? "jpg";
          const relative = `${p.campaignId}/sources/unclassified/${code}.${extension}`;
          const absolute = join(uploadsRoot, relative);
          await mkdir(dirname(absolute), { recursive: true });
          await writeFile(absolute, buffer);
          written.push(absolute);
          asset = await prisma.asset.create({
            data: {
              campaignId: p.campaignId,
              studentId: student.id,
              fileName: `${code}.${extension}`,
              path: relative,
              mimeType,
              size: buffer.length,
              checksum,
              role: AssetRole.UNCLASSIFIED,
              origin: AssetOrigin.UPLOADED,
            },
          });
        }

        // Lô: nhét vào lô cùng loại còn chỗ, hết chỗ thì mở lô bổ sung.
        const maxSize = 200;
        const kind = p.flow === "banner" ? BatchKind.BANNER : BatchKind.OUTFIT;
        let batch = await prisma.generationBatch.findFirst({
          where: { campaignId: p.campaignId, kind, totalJobs: { lt: maxSize } },
          orderBy: { createdAt: "asc" },
        });
        if (!batch) {
          const index = await prisma.generationBatch.count({
            where: { campaignId: p.campaignId, kind },
          });
          batch = await prisma.generationBatch.create({
            data: {
              campaignId: p.campaignId,
              name:
                p.flow === "banner"
                  ? `Lô banner ${index + 1}`
                  : `Lô ghép lễ phục ${index + 1}`,
              kind,
              totalJobs: 0,
              status: BatchStatus.QUEUED,
            },
          });
        }

        const campaign = await prisma.campaign.findUnique({
          where: { id: p.campaignId },
          select: { prompt: true },
        });
        const job = await prisma.generationJob.create({
          data: {
            campaignId: p.campaignId,
            batchId: batch.id,
            studentId: student.id,
            slot: p.flow === "banner" ? JobSlot.BANNER : JobSlot.OUTFIT_GRADUATION,
            sourceAssetId: p.flow === "banner" ? null : asset.id,
            prompt:
              p.flow === "banner"
                ? buildDirectBannerPrompt(campaign?.prompt ?? "")
                : STANDALONE_GRADUATION_TRY_ON_PROMPT,
            status: GenerationStatus.DRAFT,
          },
        });
        await prisma.generationBatch.update({
          where: { id: batch.id },
          data: { totalJobs: { increment: 1 }, status: BatchStatus.QUEUED },
        });

        if (p.useAi) {
          await prisma.generationJob.update({
            where: { id: job.id },
            data: { status: GenerationStatus.QUEUED },
          });
          aiJobs.push({ id: job.id, batchId: batch.id, flow: p.flow });
        } else {
          // Giữ nguyên ảnh: ảnh gốc thành kết quả, vào thẳng hàng duyệt.
          await prisma.generationOutput.create({
            data: {
              jobId: job.id,
              path: asset.path,
              mimeType: asset.mimeType,
              size: asset.size,
              checksum: asset.checksum,
              width: integrity.width,
              height: integrity.height,
            },
          });
          await prisma.generationJob.update({
            where: { id: job.id },
            data: {
              outputPath: asset.path,
              status: GenerationStatus.REVIEW_REQUIRED,
            },
          });
        }
        done += 1;
        if (done % 10 === 0) console.log(`  … đã thêm ${done}/${todo.length}`);
      } catch (error) {
        errors.push(
          `${p.hit.student_id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    if (aiJobs.length) {
      const attempts = Number(process.env.GENERATION_MAX_RETRIES ?? "3");
      await queue.addBulk(
        aiJobs.map((job) => ({
          name: job.flow === "banner" ? "generate-banner" : "generate-outfit",
          data: { generationId: job.id, batchId: job.batchId },
          opts: {
            jobId: `generation-${job.id}`,
            attempts,
            backoff: { type: "exponential" as const, delay: 5000 },
            priority: 5,
            removeOnComplete: 1000,
            removeOnFail: 2000,
          },
        })),
      );
    }
    console.log(
      `\nXong. Thêm ${done} sinh viên (${aiJobs.length} chạy AI, ${done - aiJobs.length} dùng ảnh gốc). Lỗi: ${errors.length}.`,
    );
    errors.slice(0, 20).forEach((line) => console.log(`  LỖI ${line}`));
    console.log(`Không truy ra danh tính (cần khoa xác minh): ${lost.length}`);
  } catch (error) {
    // Hỏng giữa chừng thì dọn file vừa ghi để không để lại rác.
    for (const path of written) await unlink(path).catch(() => {});
    throw error;
  } finally {
    await queue.close();
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
