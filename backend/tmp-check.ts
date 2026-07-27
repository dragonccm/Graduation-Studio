import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";
import { config } from "dotenv";
import { resolve } from "node:path";
config({ path: resolve(process.cwd(), "..", ".env") });
const p = new PrismaClient();
const SCRATCH = "C:/Users/Admin/AppData/Local/Temp/claude/c--Users-Admin-Documents-NCTU-graduate-from-university/49e8b26e-8228-4360-97b3-1a9f263188d9/scratchpad/xlsx_extract";

type ApiStudent = { student_id: string; full_name: string; lop: string; nganh: string;
  photo_url: string | null; photo_edited_url: string | null; photo_edit_preference: string | null; status: string; };

async function fetchApi(): Promise<ApiStudent[]> {
  const endpoint = process.env.STUDENT_API_ENDPOINT_URL!.trim();
  const key = process.env.STUDENT_API_ENDPOINT_KEY!.trim();
  const items: ApiStudent[] = []; let page = 0, total: number | null = null;
  while (page < 500) {
    const url = new URL(endpoint); url.searchParams.set("page", String(page)); url.searchParams.set("page_size", "200");
    const r = await fetch(url, { headers: { accept: "application/json", "X-API-Key": key } });
    const j: any = await r.json();
    const batch = j.data ?? []; total = j.total ?? total; items.push(...batch);
    if (!batch.length || (total !== null && items.length >= total)) break;
    page += 1;
  }
  return items;
}

async function main() {
  const rows = JSON.parse(readFileSync(`${SCRATCH}/parsed.json`, "utf8")) as Array<Record<string, string>>;
  const data = rows.slice(1); // bỏ header
  console.log(`Tổng số dòng trong file: ${data.length}`);

  console.log("Đang tải API...");
  const api = await fetchApi();
  const byCode = new Map(api.map((a) => [String(a.student_id ?? "").trim(), a]));
  console.log(`API: ${api.length} hồ sơ.\n`);

  const students = await p.student.findMany({
    select: { studentCode: true, fullName: true, className: true, campaignId: true,
      assets: { select: { id: true } }, jobs: { select: { status: true, outputPath: true } } },
  });
  const byCodeDb = new Map<string, typeof students>();
  for (const s of students) { if (!byCodeDb.has(s.studentCode)) byCodeDb.set(s.studentCode, []); byCodeDb.get(s.studentCode)!.push(s); }

  const results: Array<{ code: string; name: string; nganh: string; apiPhoto: string; dbAssets: string; dbJob: string; ketLuan: string }> = [];
  for (const row of data) {
    const code = (row.F ?? "").trim();
    const name = row.G ?? "";
    const nganh = row.H ?? "";
    const api = byCode.get(code);
    const dbList = byCodeDb.get(code) ?? [];
    const apiPhoto = !api ? "KHONG CO TREN API" : api.photo_url ? "co photo_url" : "KHONG co photo_url";
    const dbAssets = dbList.length ? dbList.map((s) => `${s.campaignId.slice(0, 8)}:${s.assets.length} anh`).join(",") : "khong co trong DB";
    const dbJobStatuses = dbList.flatMap((s) => s.jobs.map((j) => j.status));
    const dbJob = dbJobStatuses.length ? dbJobStatuses.join(",") : "chua co job";
    let ketLuan = "";
    if (!api) ketLuan = "MSSV sai/khong ton tai tren API";
    else if (!api.photo_url) ketLuan = "API xac nhan KHONG CO anh goc";
    else if (dbList.some((s) => s.assets.length)) ketLuan = "CO anh trong he thong -> sheet BAO SAI";
    else ketLuan = "API co photo_url nhung DB chua nhap -> can nhap lai";
    results.push({ code, name, nganh, apiPhoto, dbAssets, dbJob, ketLuan });
  }

  const groups = new Map<string, number>();
  results.forEach((r) => groups.set(r.ketLuan, (groups.get(r.ketLuan) ?? 0) + 1));
  console.log("=== TỔNG KẾT ===");
  for (const [k, v] of groups) console.log(`  ${v}\t${k}`);
  console.log();
  results.forEach((r) => console.log(`${r.code}\t${r.name}\t${r.nganh}\t| API:${r.apiPhoto}\t| DB:${r.dbAssets}\t| job:${r.dbJob}\t=> ${r.ketLuan}`));
}
main().finally(() => p.$disconnect());
