import {
  BadGatewayException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type {
  ExternalStudentRecord,
  RegistrationPeriod,
} from "./external-student-api.types";

type ExternalApiResponse = {
  success?: unknown;
  data?: unknown;
  total?: unknown;
  periodCounts?: Record<string, number>;
};

const KNOWN_PERIODS: Record<string, { name: string; dateRange: string }> = {
  "203778a5-0c80-454f-8991-70d2a2dfc10c": {
    name: "Đợt 2 (31/07/2026 - 16/08/2026)",
    dateRange: "31/07/2026 - 16/08/2026",
  },
  "4f1c671e-e7ac-44fb-bc60-b106335e6a9d": {
    name: "Đợt 1 (12/07/2026 - 21/07/2026)",
    dateRange: "12/07/2026 - 21/07/2026",
  },
};

/**
 * API phân trang tối đa 200 bản ghi/trang — đo thực nghiệm 16/07/2026, truyền
 * page_size cao hơn không có tác dụng, server tự cắt về 200.
 */
const PAGE_SIZE = 200;
/** Chặn vòng lặp vô hạn nếu API trả `total` sai; đủ cho 10.000 bản ghi. */
const MAX_PAGES = 50;

@Injectable()
export class ExternalStudentApiClient {
  private cache = new Map<
    string,
    {
      expiresAt: number;
      items: ExternalStudentRecord[];
      periods: RegistrationPeriod[];
    }
  >();
  private knownPeriods: RegistrationPeriod[] = [];

  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  /**
   * bypassCache = true: bỏ qua và ghi đè cache. Bắt buộc dùng trước khi tải
   * ảnh sinh viên — `photoUrl` là link MinIO có chữ ký, hết hạn sau vài phút
   * để bảo mật, nên cache 5 phút mặc định của danh sách là quá lâu để tin cậy
   * cho việc tải file. Chỉ dùng cache (mặc định) cho các màn hình xem trước.
   */
  async list(options?: {
    bypassCache?: boolean;
    periodId?: string;
  }): Promise<{ items: ExternalStudentRecord[]; periods: RegistrationPeriod[] }> {
    const periodId = options?.periodId?.trim() || "";
    const cacheKey = periodId ? `period:${periodId}` : "all";
    const cached = this.cache.get(cacheKey);

    if (!options?.bypassCache && cached && cached.expiresAt > Date.now()) {
      return {
        items: cached.items,
        periods: cached.periods.length ? cached.periods : this.knownPeriods,
      };
    }

    const endpoint = this.config.get<string>("STUDENT_API_ENDPOINT_URL")?.trim();
    const configuredKey = this.config
      .get<string>("STUDENT_API_ENDPOINT_KEY")
      ?.trim();
    if (!endpoint || !configuredKey) {
      throw new ServiceUnavailableException(
        "Chưa cấu hình URL hoặc key của API danh sách sinh viên.",
      );
    }

    const authHeaders = this.buildAuthHeaders(configuredKey);
    const timeoutMs = Number(
      this.config.get<string>("STUDENT_API_TIMEOUT_MS", "30000"),
    );

    const items: ExternalStudentRecord[] = [];
    let page = 0;
    let expectedTotal: number | null = null;
    let capturedPeriods: RegistrationPeriod[] = [];

    while (page < MAX_PAGES) {
      const url = new URL(endpoint);
      url.searchParams.set("page", String(page));
      url.searchParams.set("page_size", String(PAGE_SIZE));
      if (periodId) {
        url.searchParams.set("period_id", periodId);
      }

      let response: Response;
      try {
        response = await fetch(url, {
          headers: { accept: "application/json", ...authHeaders },
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        throw new BadGatewayException(
          "Không kết nối được API danh sách sinh viên. Hãy thử lại.",
        );
      }

      if (response.status === 401 || response.status === 403) {
        throw new ServiceUnavailableException(
          "Key API danh sách sinh viên không hợp lệ hoặc đã hết hạn.",
        );
      }
      if (!response.ok) {
        throw new BadGatewayException(
          `API danh sách sinh viên trả về lỗi ${response.status}.`,
        );
      }

      const payload = (await response.json()) as ExternalApiResponse;
      if (payload.success !== true || !Array.isArray(payload.data)) {
        throw new BadGatewayException(
          "API danh sách sinh viên trả về dữ liệu không đúng cấu trúc.",
        );
      }

      if (payload.periodCounts && typeof payload.periodCounts === "object") {
        capturedPeriods = Object.entries(payload.periodCounts).map(
          ([id, count]) => {
            const meta = KNOWN_PERIODS[id];
            return {
              id,
              name: meta?.name ?? `Đợt (${id.slice(0, 8)})`,
              dateRange: meta?.dateRange ?? "",
              count: typeof count === "number" ? count : 0,
            };
          },
        );
        if (capturedPeriods.length) {
          this.knownPeriods = capturedPeriods;
        }
      }

      items.push(
        ...payload.data.map((item, index) =>
          this.mapRecord(item, page * PAGE_SIZE + index),
        ),
      );
      expectedTotal =
        typeof payload.total === "number" ? payload.total : null;
      const gotFullPage = payload.data.length === PAGE_SIZE;

      if (
        payload.data.length === 0 ||
        (expectedTotal !== null && items.length >= expectedTotal) ||
        !gotFullPage
      )
        break;
      page += 1;
    }

    const periods = capturedPeriods.length
      ? capturedPeriods
      : this.knownPeriods.length
        ? this.knownPeriods
        : Object.entries(KNOWN_PERIODS).map(([id, meta]) => ({
            id,
            name: meta.name,
            dateRange: meta.dateRange,
            count: 0,
          }));

    const cacheTtlMs = Number(
      this.config.get<string>("STUDENT_API_CACHE_TTL_MS", "300000"),
    );
    this.cache.set(cacheKey, {
      expiresAt: Date.now() + cacheTtlMs,
      items,
      periods,
    });
    return { items, periods };
  }

  /**
   * Tải ảnh tại link MinIO của một hồ sơ. Trả null thay vì throw khi thất bại
   * (link hết hạn giữa chừng, mạng lỗi...): tải ảnh cho hàng trăm sinh viên là
   * việc chạy theo lô, một link chết không được làm sập cả lô.
   */
  async downloadPhoto(
    photoUrl: string,
  ): Promise<{ buffer: Buffer; mimeType: string } | null> {
    const timeoutMs = Number(
      this.config.get<string>("STUDENT_PHOTO_TIMEOUT_MS", "15000"),
    );
    try {
      const response = await fetch(photoUrl, {
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) return null;
      const buffer = Buffer.from(await response.arrayBuffer());
      if (!buffer.length) return null;
      const mimeType = response.headers.get("content-type") ?? "image/jpeg";
      return { buffer, mimeType: mimeType.split(";")[0].trim() };
    } catch {
      return null;
    }
  }

  /**
   * Tải NGƯỢC ảnh đã tạo/duyệt lên hệ thống đăng ký tốt nghiệp qua endpoint
   * `.../graduation-registration/update-edited-photo`. Cùng host và cùng key
   * (X-API-Key) với API danh sách, nên URL suy ra từ STUDENT_API_ENDPOINT_URL
   * (thay path cuối), có thể ghi đè bằng GRADUATION_PHOTO_UPDATE_URL.
   *
   * Trả về kết quả từng ảnh thay vì ném lỗi: tải hàng loạt hàng trăm ảnh, một
   * ảnh hỏng không được làm hỏng cả lô.
   */
  async updateEditedPhoto(
    masv: string,
    photoDataUri: string,
    photoName: string,
  ): Promise<{ ok: boolean; status: number; message?: string }> {
    const configuredKey = this.config
      .get<string>("STUDENT_API_ENDPOINT_KEY")
      ?.trim();
    const url = this.updateUrl();
    if (!url || !configuredKey)
      throw new ServiceUnavailableException(
        "Chưa cấu hình URL/key để tải ảnh lên hệ thống đăng ký tốt nghiệp.",
      );
    const timeoutMs = Number(
      this.config.get<string>("STUDENT_API_TIMEOUT_MS", "30000"),
    );
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          ...this.buildAuthHeaders(configuredKey),
        },
        body: JSON.stringify({
          masv,
          photo: photoDataUri,
          photo_name: photoName,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.ok) return { ok: true, status: response.status };
      return {
        ok: false,
        status: response.status,
        message: (await response.text().catch(() => "")).slice(0, 200),
      };
    } catch (error) {
      return {
        ok: false,
        status: 0,
        message: error instanceof Error ? error.message : "Lỗi mạng.",
      };
    }
  }

  /** Suy URL update từ URL danh sách (thay segment cuối `list`), hoặc lấy override. */
  private updateUrl(): string {
    const override = this.config
      .get<string>("GRADUATION_PHOTO_UPDATE_URL")
      ?.trim();
    if (override) return override;
    const list = this.config.get<string>("STUDENT_API_ENDPOINT_URL")?.trim();
    if (!list) return "";
    try {
      // Bỏ segment cuối (`list`) rồi nối `update-edited-photo` cùng thư mục.
      const base = list.replace(/\/+$/, "").replace(/[^/]+$/, "");
      return new URL("update-edited-photo", base).toString();
    } catch {
      return "";
    }
  }

  /**
   * API chấp nhận hai kiểu key, đo thực nghiệm 16/07/2026: JWT ngắn hạn (sống
   * 60 phút) qua `Authorization: Bearer`, hoặc key cố định qua `X-API-Key`.
   * Key dạng `client-id:JWT` được tách lấy phần JWT; giá trị không có dạng JWT
   * (ba phần cách nhau bằng dấu chấm) được coi là key cố định và gửi nguyên
   * văn qua `X-API-Key` — không còn ném lỗi "sai định dạng" như trước, vì giờ
   * cả hai kiểu key đều hợp lệ.
   */
  private buildAuthHeaders(configuredKey: string): Record<string, string> {
    const separator = configuredKey.indexOf(":");
    const token =
      separator >= 0 ? configuredKey.slice(separator + 1) : configuredKey;
    if (token.split(".").length === 3) return { authorization: `Bearer ${token}` };
    return { "X-API-Key": configuredKey };
  }

  private mapRecord(value: unknown, index: number): ExternalStudentRecord {
    if (!value || typeof value !== "object") {
      throw new BadGatewayException(
        `Hồ sơ thứ ${index + 1} từ API không phải một bản ghi hợp lệ.`,
      );
    }
    const record = value as Record<string, unknown>;
    const studentCode = this.text(record.student_id);
    const fullName = this.text(record.full_name);
    const className = this.text(record.lop);
    if (!studentCode || !fullName || !className) {
      throw new BadGatewayException(
        `Hồ sơ thứ ${index + 1} từ API thiếu mã sinh viên, họ tên hoặc lớp.`,
      );
    }
    const year = Number(record.ceremony_year);
    // API đặt tên field là `khoa` nhưng chứa năm khóa (2022, 2021...), không
    // phải tên khoa. API không có field nào chứa tên khoa.
    const cohort = Number(record.khoa);
    return {
      externalRecordId: this.text(record.id),
      ticketNumber: this.text(record.ticket_number),
      studentCode,
      fullName,
      email: this.text(record.email),
      personalEmail: this.text(record.personal_email),
      emailVerified: this.boolean(record.email_verified),
      joinAlumni: this.boolean(record.join_alumni),
      phone: this.text(record.phone),
      className,
      cohortYear: Number.isInteger(cohort) ? cohort : null,
      major: this.text(record.nganh),
      ceremonyYear: Number.isInteger(year) ? year : null,
      attending: record.attend === true || record.attend === "true",
      registrationStatus: this.text(record.status),
      photoUrl: this.text(record.photo_url),
      photoCrop: record.photo_crop ?? null,
      photoEditPreference: this.text(record.photo_edit_preference),
      recordSource: this.text(record.source),
      language: this.text(record.language),
      note: this.text(record.note),
      createdAt: this.text(record.created_at),
      updatedAt: this.text(record.updated_at),
      emsStatusCode: this.text(record.ems_status_code),
      emsStatusLabel: this.text(record.ems_status_label),
      emsDecisionNumber: this.text(record.ems_decision_number),
      emsStatusUpdatedAt: this.text(record.ems_status_updated_at),
    };
  }

  private text(value: unknown) {
    return typeof value === "string" || typeof value === "number"
      ? String(value).trim()
      : "";
  }

  private boolean(value: unknown) {
    return value === true || value === "true" || value === 1 || value === "1";
  }
}
