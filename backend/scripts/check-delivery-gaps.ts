/**
 * Soát thiếu trước khi bàn giao: đối chiếu CSDL với API đăng ký tốt nghiệp.
 *
 * Chạy trước mỗi lần bàn giao để không phát hiện thiếu sau khi đã giao. Sáu
 * nhóm dưới đây là toàn bộ cách một sinh viên có thể rơi mất:
 *
 *   1. Có trong lô nhưng KHÔNG có trên API  -> đẩy ảnh lên sẽ 404.
 *   2. Đã duyệt nhưng API chưa nhận ảnh     -> còn thiếu bước đẩy lên.
 *   3. Đủ điều kiện trên API mà thiếu trong lô -> chưa ai làm ảnh cho họ.
 *   4. Có trong lô nhưng chưa có ảnh nào    -> đang chờ hoặc lỗi.
 *   5. Trong lô mà API không xếp diện sửa ảnh -> lần nhập lại từ API sẽ bỏ sót.
 *   6. Hồ sơ API không có ảnh gốc           -> cổng đăng ký nhìn vào sẽ thấy trống.
 *
 * Chạy: npx tsx scripts/check-delivery-gaps.ts --outfit <id> --banner <id>
 */
import { GenerationStatus, PrismaClient } from "@prisma/client";
import { config } from "dotenv";
import { resolve } from "node:path";
import { isBannerOnlyStudent } from "../src/modules/outfits/outfit.types";

config({ path: resolve(process.cwd(), "..", ".env") });

const arg = (name: string, fallback?: string) => {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
};

type ApiStudent = {
  student_id: string;
  full_name: string;
  lop: string;
  nganh: string;
  photo_url: string | null;
  photo_edited_url: string | null;
  photo_edit_preference: string | null;
};

async function fetchApi(): Promise<ApiStudent[]> {
  const endpoint = process.env.STUDENT_API_ENDPOINT_URL?.trim();
  const key = process.env.STUDENT_API_ENDPOINT_KEY?.trim();
  if (!endpoint || !key) throw new Error("Thiếu cấu hình API sinh viên.");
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
    if (!response.ok) throw new Error(`API trả ${response.status}.`);
    const body = (await response.json()) as { data?: ApiStudent[]; total?: number };
    const batch = body.data ?? [];
    total = body.total ?? total;
    items.push(...batch);
    if (!batch.length || (total !== null && items.length >= total)) break;
    page += 1;
  }
  return items;
}

const SETTLED = [
  GenerationStatus.REVIEW_REQUIRED,
  GenerationStatus.SUSPICIOUS,
  GenerationStatus.APPROVED,
  GenerationStatus.REJECTED,
];

async function main() {
  const outfitId = arg("outfit");
  const bannerId = arg("banner");
  if (!outfitId || !bannerId)
    throw new Error("Cần --outfit <id đợt lễ phục> --banner <id đợt banner>.");

  const prisma = new PrismaClient();
  try {
    console.log("Đang tải danh sách API…");
    const api = await fetchApi();
    const byCode = new Map(
      api.map((a) => [String(a.student_id ?? "").trim(), a]),
    );
    const rows = await prisma.student.findMany({
      where: { campaignId: { in: [outfitId, bannerId] } },
      select: {
        studentCode: true,
        fullName: true,
        className: true,
        major: true,
        campaignId: true,
        recordSource: true,
        jobs: { select: { status: true } },
      },
    });
    // Sinh viên Y khoa có mặt ở cả đợt lễ phục lẫn đợt banner. Gộp theo mã số,
    // nếu không sẽ báo "chưa có ảnh" cho người đã có ảnh ở luồng bên kia.
    const merged = new Map<string, (typeof rows)[number]>();
    for (const row of rows) {
      const current = merged.get(row.studentCode);
      if (!current) merged.set(row.studentCode, { ...row });
      else {
        current.jobs = [...current.jobs, ...row.jobs];
        if (row.recordSource === "photo_form") current.recordSource = row.recordSource;
      }
    }
    const students = [...merged.values()];
    console.log(`API: ${api.length} hồ sơ | trong lô: ${students.length} sinh viên\n`);

    const show = (title: string, list: string[], hint: string) => {
      console.log(`${list.length ? "⚠" : "✓"}  ${title}: ${list.length}`);
      if (!list.length) return;
      console.log(`     ${hint}`);
      list.slice(0, 12).forEach((line) => console.log(`     - ${line}`));
      if (list.length > 12) console.log(`     … và ${list.length - 12} bạn nữa`);
    };
    const label = (s: (typeof students)[number]) =>
      `${s.studentCode} ${s.fullName} (${s.className})`;

    show(
      "Trong lô nhưng KHÔNG có trên API",
      students.filter((s) => !byCode.has(s.studentCode)).map(label),
      "Đẩy ảnh lên sẽ báo không tìm thấy mã. Cần khoa thêm hồ sơ vào hệ đăng ký.",
    );

    const approved = students.filter((s) =>
      s.jobs.some((j) => j.status === GenerationStatus.APPROVED),
    );
    show(
      "Đã duyệt nhưng API chưa nhận ảnh",
      approved
        .filter((s) => !byCode.get(s.studentCode)?.photo_edited_url)
        .map(label),
      "Còn thiếu bước đẩy lên: vào 'Xuất & đưa ảnh lên API' bấm tải hàng loạt.",
    );

    const inDb = new Set(students.map((s) => s.studentCode));
    show(
      "Đủ điều kiện trên API mà thiếu trong lô",
      api
        .filter(
          (a) =>
            a.photo_edit_preference === "allow_edit" &&
            !inDb.has(String(a.student_id).trim()),
        )
        .map((a) => `${a.student_id} ${a.full_name} (${a.lop})`),
      "Chưa ai làm ảnh cho họ. Bấm 'Nạp thêm từ API' ở luồng tương ứng.",
    );

    show(
      "Trong lô nhưng chưa có ảnh nào",
      students
        .filter((s) => !s.jobs.some((j) => SETTLED.includes(j.status)))
        .map(
          (s) =>
            `${label(s)} — ${s.jobs.length ? s.jobs.map((j) => j.status).join(",") : "chưa có job"}`,
        ),
      "Đang chờ tạo hoặc đang lỗi. Xem bảng theo dõi lô.",
    );

    show(
      "Trong lô mà API không xếp diện sửa ảnh",
      students
        .filter((s) => {
          const a = byCode.get(s.studentCode);
          return a && a.photo_edit_preference !== "allow_edit";
        })
        .map(
          (s) =>
            `${label(s)} — API ghi "${byCode.get(s.studentCode)?.photo_edit_preference ?? "(trống)"}"` +
            (s.recordSource === "photo_form" ? " [nhập từ biểu mẫu ảnh]" : ""),
        ),
      "Họ chỉ còn trong CSDL này. Lần nhập lại từ API sẽ KHÔNG tự tạo lại — đừng dựng lại đợt từ đầu.",
    );

    show(
      "Hồ sơ API chưa có ảnh gốc",
      students
        .filter((s) => byCode.has(s.studentCode) && !byCode.get(s.studentCode)!.photo_url)
        .map(label),
      "Ảnh của họ chỉ có trong hệ thống này (nộp qua biểu mẫu). Đẩy ảnh đã duyệt lên là lấp được.",
    );

    // Đếm gọn để biết còn bao xa mới xong.
    const doneOutfit = students.filter(
      (s) => !isBannerOnlyStudent(s) && s.jobs.some((j) => j.status === GenerationStatus.APPROVED),
    ).length;
    const doneBanner = students.filter(
      (s) => isBannerOnlyStudent(s) && s.jobs.some((j) => j.status === GenerationStatus.APPROVED),
    ).length;
    console.log(
      `\nĐã duyệt đạt: lễ phục ${doneOutfit} | banner ${doneBanner} | tổng ${doneOutfit + doneBanner}/${students.length}`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
