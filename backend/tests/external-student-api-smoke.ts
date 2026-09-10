import { ConfigService } from "@nestjs/config";
import { ExternalStudentApiClient } from "../src/modules/students/external-student-api.client";
import {
  canGenerateBanner,
  groupMajors,
  isHealthMajor,
} from "../src/modules/students/external-student-api.types";

function check(condition: unknown, message: string) {
  if (!condition) throw new Error(`Sai kỳ vọng: ${message}`);
}

function record(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    student_id: "SV001",
    full_name: "Sinh viên kiểm thử",
    lop: "Lớp A",
    khoa: "2022",
    nganh: "Dược học",
    ceremony_year: 2026,
    attend: true,
    status: "registered",
    photo_url: "https://example.test/photo.jpg",
    photo_edit_preference: "allow_edit",
    source: "portal",
    ...overrides,
  };
}

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

async function main() {
  const originalFetch = globalThis.fetch;

  try {
    // --- 1. JWT dạng client-id:JWT: tách đúng JWT, gửi qua Authorization: Bearer.
    let authorizationHeader = "";
    globalThis.fetch = async (_input, init) => {
      authorizationHeader = new Headers(init?.headers).get("authorization") ?? "";
      return jsonResponse({
        success: true,
        data: [
          record(),
          record({
            id: 2,
            student_id: "SV002",
            full_name: "Sinh viên không cho sửa ảnh",
            lop: "Lớp B",
            khoa: "2021",
            nganh: "Quản trị kinh doanh",
            photo_url: "https://example.test/photo-2.jpg",
            photo_edit_preference: "keep_original",
          }),
        ],
      });
    };
    const jwtClient = new ExternalStudentApiClient(
      new ConfigService({
        STUDENT_API_ENDPOINT_URL: "https://example.test/students",
        STUDENT_API_ENDPOINT_KEY: "client-id:header.payload.signature",
        STUDENT_API_TIMEOUT_MS: "30000",
      }),
    );
    const { items: students } = await jwtClient.list();

    check(
      authorizationHeader === "Bearer header.payload.signature",
      "backend chưa tách đúng JWT khỏi key ghép",
    );
    check(
      students.length === 2 && students.filter(canGenerateBanner).length === 1,
      "bộ lọc quyền chỉnh sửa ảnh trả kết quả không đúng",
    );
    check(
      students[0].cohortYear === 2022 && students[0].ceremonyYear === 2026,
      `ánh xạ thông tin sinh viên sai: cohortYear=${students[0].cohortYear}, ceremonyYear=${students[0].ceremonyYear}`,
    );
    check(
      isHealthMajor(students[0].major) && !isHealthMajor(students[1].major),
      "nhận diện khối ngành sức khỏe trả kết quả không đúng",
    );

    // Tên ngành trong dữ liệu thật viết hoa/thường không nhất quán. Gom nhóm
    // sai là bỏ sót sinh viên mà không ai biết, nên chốt bằng kiểm tra riêng.
    const grouped = groupMajors([
      { ...students[0], major: "Kỹ thuật Xét nghiệm y học" },
      { ...students[0], major: "Kỹ thuật xét nghiệm y học" },
      { ...students[0], major: "Y khoa" },
    ]);
    const xetNghiem = grouped.find((group) => group.key.includes("xét nghiệm"));
    check(
      grouped.length === 2 && xetNghiem?.total === 2 && xetNghiem.variants.length === 2,
      `gom nhóm ngành sai: ${JSON.stringify(grouped.map((g) => [g.label, g.total]))}`,
    );

    // --- 2. Key cố định (không phải JWT, ba phần cách dấu chấm): phải gửi qua
    // X-API-Key, KHÔNG qua Authorization — key cố định thay JWT 60 phút, xác
    // nhận bằng thực nghiệm 16/07/2026 trên API thật của trường.
    let apiKeyHeader = "";
    let sawAuthorizationHeader = false;
    globalThis.fetch = async (_input, init) => {
      const headers = new Headers(init?.headers);
      apiKeyHeader = headers.get("x-api-key") ?? "";
      sawAuthorizationHeader = headers.has("authorization");
      return jsonResponse({ success: true, data: [record()] });
    };
    const fixedKeyClient = new ExternalStudentApiClient(
      new ConfigService({
        STUDENT_API_ENDPOINT_URL: "https://example.test/students",
        STUDENT_API_ENDPOINT_KEY:
          "grad_photo_54d50a738d992365ac75c4a187a52facc42e51fcb3d0cf84ef95dc4107f195d1",
        STUDENT_API_TIMEOUT_MS: "30000",
      }),
    );
    await fixedKeyClient.list();
    check(
      apiKeyHeader ===
        "grad_photo_54d50a738d992365ac75c4a187a52facc42e51fcb3d0cf84ef95dc4107f195d1",
      "key cố định phải gửi nguyên văn qua header X-API-Key",
    );
    check(!sawAuthorizationHeader, "key cố định không được gửi qua Authorization");

    // --- 3. Phân trang: API giới hạn 200 bản ghi/trang (đo thực nghiệm), nên
    // client phải tự gọi lặp cho tới khi đủ `total`. Mô phỏng 250 bản ghi chia
    // hai trang để chắc chắn vòng lặp thực sự chạy, không chỉ dừng sau 1 lần.
    const totalRecords = 250;
    let pagesRequested = 0;
    globalThis.fetch = async (input) => {
      pagesRequested += 1;
      const url = new URL(String(input));
      const page = Number(url.searchParams.get("page"));
      const pageSize = Number(url.searchParams.get("page_size"));
      check(pageSize === 200, `client phải xin page_size=200, nhận ${pageSize}`);
      const start = page * pageSize;
      const data = Array.from(
        { length: Math.max(0, Math.min(pageSize, totalRecords - start)) },
        (_, index) => record({ id: start + index, student_id: `PAGE${start + index}` }),
      );
      return jsonResponse({ success: true, data, total: totalRecords });
    };
    const pagedClient = new ExternalStudentApiClient(
      new ConfigService({
        STUDENT_API_ENDPOINT_URL: "https://example.test/paged",
        STUDENT_API_ENDPOINT_KEY: "grad_photo_static_key_no_dots",
        STUDENT_API_TIMEOUT_MS: "30000",
      }),
    );
    const { items: paged } = await pagedClient.list();
    check(
      paged.length === totalRecords,
      `phải lấy đủ ${totalRecords} bản ghi qua nhiều trang, nhận ${paged.length}`,
    );
    check(pagesRequested === 2, `phải gọi đúng 2 trang, nhận ${pagesRequested} lượt`);
    check(
      new Set(paged.map((s) => s.studentCode)).size === totalRecords,
      "không được có bản ghi trùng lặp giữa các trang",
    );

    console.log("External student API smoke test passed");
  } finally {
    globalThis.fetch = originalFetch;
  }
}

void main();
