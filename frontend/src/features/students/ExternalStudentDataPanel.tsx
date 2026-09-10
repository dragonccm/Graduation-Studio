import { FormEvent, useEffect, useState } from "react";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  ExternalLink,
  Search,
} from "lucide-react";
import {
  api,
  type ExternalStudentApiRecord,
  type ExternalStudentSummary,
  type MajorGroup,
  type RegistrationPeriod,
} from "../../services/apiClient";

type DataPage = {
  summary: ExternalStudentSummary;
  periods?: RegistrationPeriod[];
  majors: MajorGroup[];
  total: number;
  page: number;
  pageSize: number;
  items: ExternalStudentApiRecord[];
};

function text(value: string | number | null | undefined) {
  return value === "" || value === null || value === undefined ? "—" : String(value);
}

function formatDate(value: string) {
  if (!value) return "—";
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date(value));
  } catch {
    return value;
  }
}

function cropValue(value: unknown) {
  if (!value) return "—";
  try {
    return typeof value === "string" ? value : JSON.stringify(value);
  } catch {
    return "—";
  }
}

function StudentPhotoThumbnail({ photoUrl, fullName }: { photoUrl?: string | null; fullName: string }) {
  if (!photoUrl) return <span className="photo-placeholder">—</span>;
  return (
    <img
      src={photoUrl}
      alt={fullName}
      className="student-table-photo"
      loading="lazy"
      style={{ width: "32px", height: "40px", objectFit: "cover", borderRadius: "4px" }}
      onError={(e) => {
        (e.currentTarget as HTMLElement).style.display = "none";
      }}
    />
  );
}

function downloadCsv(items: ExternalStudentApiRecord[]) {
  const rows = [
    [
      "Mã SV",
      "Số vé",
      "Họ và tên",
      "Email",
      "Email cá nhân",
      "Số điện thoại",
      "Lớp",
      "Khóa",
      "Ngành",
      "Năm lễ",
      "Tham dự",
      "Trạng thái",
      "Quyền sửa ảnh",
      "Trạng thái EMS",
      "Số QĐ",
      "Giới tính",
      "Link ảnh nguồn",
      "Nguồn",
    ],
    ...items.map((student) => [
      student.studentCode,
      student.ticketNumber,
      student.fullName,
      student.email,
      student.personalEmail,
      student.phone,
      student.className,
      student.cohortYear ?? "",
      student.major,
      student.ceremonyYear ?? "",
      student.attending ? "Có" : "Không",
      student.registrationStatus,
      student.photoEditPreference === "allow_edit" ? "Cho phép" : "Giữ nguyên",
      student.emsStatusLabel || student.emsStatusCode || "",
      student.emsDecisionNumber || "",
      (student as any).emsGenderLabel || (student as any).emsGender || "",
      student.photoUrl,
      student.recordSource,
    ]),
  ];
  const csv = rows
    .map((row) =>
      row
        .map((col) => `"${String(col ?? "").replaceAll('"', '""')}"`)
        .join(","),
    )
    .join("\r\n");
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `danh-sach-sinh-vien-nguon-${Date.now()}.csv`;
  link.click();
}

function StudentThumbnail({
  url,
  fullName,
}: {
  url: string;
  fullName: string;
}) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) {
    return (
      <div className="external-student-thumb-placeholder">
        <span>{fullName.slice(0, 1).toUpperCase() || "?"}</span>
      </div>
    );
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="external-student-thumb-link"
      title="Mở ảnh gốc trong tab mới"
    >
      <img
        src={url}
        alt={fullName}
        className="external-student-thumb"
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
      />
    </a>
  );
}

export function ExternalStudentDataPanel({
  campaignId,
  selectedMajorKeys = [],
  onLoaded,
}: {
  campaignId?: string;
  selectedMajorKeys?: string[];
  onLoaded?: (data: {
    summary: ExternalStudentSummary;
    majors: MajorGroup[];
    periods?: RegistrationPeriod[];
  }) => void;
}) {
  const [data, setData] = useState<DataPage | null>(null);
  const [search, setSearch] = useState("");
  const [selectedPeriodId, setSelectedPeriodId] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [packaging, setPackaging] = useState(false);
  const [packagingAll, setPackagingAll] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<ExternalStudentApiRecord | null>(null);

  const load = async (
    page: number,
    nextSearch = search,
    nextPeriodId = selectedPeriodId,
  ) => {
    if (!campaignId) {
      setError("Hãy lưu đợt tốt nghiệp trước khi xem dữ liệu API.");
      return;
    }
    try {
      setLoading(true);
      setError("");
      setSelected(null);
      const next = await api.listExternalStudents(campaignId, {
        page,
        pageSize: 50,
        search: nextSearch,
        periodId: nextPeriodId,
      });
      setData(next);
      onLoaded?.({
        summary: next.summary,
        majors: next.majors,
        periods: next.periods,
      });
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Không tải được dữ liệu từ API sinh viên.",
      );
    } finally {
      setLoading(false);
    }
  };

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    void load(1);
  };
  const exportSelected = async () => {
    if (!campaignId || !selectedMajorKeys.length) return;
    try {
      setExporting(true);
      setError("");
      const result = await api.listExternalStudentsForExport(
        campaignId,
        selectedMajorKeys,
        selectedPeriodId,
      );
      downloadCsv(result.items);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Không xuất được danh sách sinh viên.",
      );
    } finally {
      setExporting(false);
    }
  };
  const downloadSourcePackage = async () => {
    if (!campaignId || !selectedMajorKeys.length) return;
    try {
      setPackaging(true);
      setError("");
      const result = await api.createExternalSourcePackage(
        campaignId,
        selectedMajorKeys,
        selectedPeriodId,
      );
      const link = document.createElement("a");
      link.href = result.url;
      link.download = result.fileName;
      link.click();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Không đóng gói được ảnh nguồn.",
      );
    } finally {
      setPackaging(false);
    }
  };
  const downloadFullSourcePackage = async () => {
    if (!campaignId) return;
    try {
      setPackagingAll(true);
      setError("");
      const result = await api.createFullExternalSourcePackage(
        campaignId,
        selectedPeriodId,
      );
      const link = document.createElement("a");
      link.href = result.url;
      link.download = result.fileName;
      link.click();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Không đóng gói được toàn bộ ảnh nguồn.",
      );
    } finally {
      setPackagingAll(false);
    }
  };
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  useEffect(() => {
    void load(1, "", "");
    // Lần tải đầu dùng trang 1, các lần sau do người vận hành tìm/chuyển trang.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId]);

  return (
    <section className="data-section external-student-data">
      <div className="section-heading external-student-heading">
        <div>
          <Database size={20} />
          <div>
            <strong>Dữ liệu trả về từ API sinh viên</strong>
            <span>
              Xem toàn bộ hồ sơ theo từng trang; mã OTP không được hiển thị.
            </span>
          </div>
        </div>
        <div className="external-student-heading-actions">
          <button
            type="button"
            className="secondary-button compact-button"
            disabled={exporting || packaging || !selectedMajorKeys.length}
            onClick={() => void exportSelected()}
            title={selectedMajorKeys.length ? "Tải danh sách đủ điều kiện của các ngành đã chọn" : "Chọn ít nhất một ngành trước"}
          >
            <Download size={16} />
            {exporting ? "Đang xuất..." : "Tải ảnh & thông tin CSV"}
          </button>
          <button
            type="button"
            className="primary-button compact-button"
            disabled={exporting || packaging || packagingAll || !selectedMajorKeys.length}
            onClick={() => void downloadSourcePackage()}
            title={selectedMajorKeys.length ? "Tải ZIP gồm ảnh nguồn và danh sách sinh viên đã lọc" : "Chọn ít nhất một ngành trước"}
          >
            <Download size={16} />
            {packaging ? "Đang đóng gói ảnh..." : "Tải ảnh nguồn ZIP"}
          </button>
          <button
            type="button"
            className="secondary-button compact-button"
            disabled={exporting || packaging || packagingAll}
            onClick={() => void downloadFullSourcePackage()}
            title="Tải toàn bộ hồ sơ API; CSV gồm cả người không có ảnh, ZIP chỉ kèm ảnh có sẵn"
          >
            <Download size={16} />
            {packagingAll ? "Đang đóng gói tất cả..." : "Tải toàn bộ ảnh nguồn ZIP"}
          </button>
          <button
            type="button"
            className="secondary-button compact-button"
            disabled={loading || exporting || packaging}
            onClick={() => void load(1)}
          >
            {loading ? "Đang tải..." : data ? "Tải lại dữ liệu" : "Tải dữ liệu API"}
          </button>
        </div>
      </div>

      {error && <div className="inline-error" role="alert">{error}</div>}

      {data && (
        <>
          <div className="external-student-summary">
            <span><strong>{data.summary.total.toLocaleString("vi-VN")}</strong>Tổng hồ sơ</span>
            <span><strong>{data.summary.attending.toLocaleString("vi-VN")}</strong>Xác nhận tham dự</span>
            <span><strong>{data.summary.canEditPhoto.toLocaleString("vi-VN")}</strong>Cho phép chỉnh sửa</span>
            <span><strong>{data.summary.eligible.toLocaleString("vi-VN")}</strong>Đủ điều kiện tạo ảnh</span>
          </div>

          {data.periods && data.periods.length > 0 && (
            <div className="external-student-periods">
              <div className="period-filter-header">
                <Calendar size={16} />
                <strong>Đợt đăng ký:</strong>
              </div>
              <div className="period-pills">
                <button
                  type="button"
                  className={`period-pill ${selectedPeriodId === "" ? "is-active" : ""}`}
                  onClick={() => {
                    setSelectedPeriodId("");
                    void load(1, search, "");
                  }}
                >
                  Tất cả các đợt
                </button>
                {data.periods.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`period-pill ${selectedPeriodId === p.id ? "is-active" : ""}`}
                    onClick={() => {
                      setSelectedPeriodId(p.id);
                      void load(1, search, p.id);
                    }}
                  >
                    <span>{p.name}</span>
                    {p.count > 0 && (
                      <span className="period-pill-count">
                        {p.count.toLocaleString("vi-VN")}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

          <form className="external-student-search" onSubmit={submitSearch}>
            <Search size={18} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Tìm mã sinh viên, họ tên, email, số điện thoại, lớp, khoa hoặc ngành"
            />
            <button type="submit" className="secondary-button" disabled={loading}>
              Tìm dữ liệu
            </button>
          </form>

          <div className="table-wrap external-student-table-wrap">
            <table className="external-student-table">
              <thead>
                <tr>
                  <th>Mã SV / vé</th>
                  <th>Họ và tên</th>
                  <th>Ảnh đăng ký</th>
                  <th>Liên hệ</th>
                  <th>Ngành / lớp / khóa</th>
                  <th>Tham dự</th>
                  <th>Chỉnh sửa ảnh</th>
                  <th>Trạng thái</th>
                  <th>Cập nhật</th>
                  <th aria-label="Xem chi tiết" />
                </tr>
              </thead>
              <tbody>
                {data.items.map((student) => (
                  <tr key={student.externalRecordId || student.studentCode}>
                    <td>
                      <strong className="mono">{text(student.studentCode)}</strong>
                      <span className="external-subline">Vé: {text(student.ticketNumber)}</span>
                    </td>
                    <td>{text(student.fullName)}</td>
                    <td>
                      <StudentPhotoThumbnail
                        photoUrl={student.photoUrl}
                        fullName={student.fullName}
                      />
                    </td>
                    <td>
                      <span>{text(student.email)}</span>
                      <span className="external-subline">{text(student.phone)}</span>
                    </td>
                    <td>
                      <span>{text(student.major)}</span>
                      <span className="external-subline">
                        {text(student.className)}
                        {student.cohortYear ? ` · Khóa ${student.cohortYear}` : ""}
                      </span>
                    </td>
                    <td>
                      <span className={`status-text ${student.attending ? "success" : "danger"}`}>
                        {student.attending ? "Có" : "Không"}
                      </span>
                    </td>
                    <td>{text(student.photoEditPreference)}</td>
                    <td>{text(student.registrationStatus)}</td>
                    <td>{formatDate(student.updatedAt)}</td>
                    <td>
                      <button
                        type="button"
                        className="row-detail-button"
                        onClick={() => setSelected(student)}
                      >
                        Chi tiết
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <footer className="table-footer external-student-footer">
            <span>
              {data.total.toLocaleString("vi-VN")} hồ sơ · trang {data.page}/{totalPages}
            </span>
            <div className="pagination-actions">
              <button
                type="button"
                className="secondary-button"
                disabled={loading || data.page <= 1}
                onClick={() => void load(data.page - 1)}
              >
                <ChevronLeft size={16} /> Trước
              </button>
              <button
                type="button"
                className="secondary-button"
                disabled={loading || data.page >= totalPages}
                onClick={() => void load(data.page + 1)}
              >
                Sau <ChevronRight size={16} />
              </button>
            </div>
          </footer>

          {selected && (
            <div className="external-student-detail">
              <div className="external-student-detail-heading">
                <div>
                  <strong>{selected.fullName}</strong>
                  <span>{selected.studentCode} · {selected.className}</span>
                </div>
                <button type="button" className="secondary-button" onClick={() => setSelected(null)}>
                  Đóng chi tiết
                </button>
              </div>
              <dl className="external-student-detail-grid">
                <div><dt>ID nguồn</dt><dd>{text(selected.externalRecordId)}</dd></div>
                <div><dt>Số vé</dt><dd>{text(selected.ticketNumber)}</dd></div>
                <div><dt>Email trường</dt><dd>{text(selected.email)}</dd></div>
                <div><dt>Email cá nhân</dt><dd>{text(selected.personalEmail)}</dd></div>
                <div><dt>Email xác minh</dt><dd>{selected.emailVerified ? "Có" : "Không"}</dd></div>
                <div><dt>Tham gia alumni</dt><dd>{selected.joinAlumni ? "Có" : "Không"}</dd></div>
                <div><dt>Số điện thoại</dt><dd>{text(selected.phone)}</dd></div>
                <div><dt>Năm lễ</dt><dd>{text(selected.ceremonyYear)}</dd></div>
                <div><dt>Nguồn</dt><dd>{text(selected.recordSource)}</dd></div>
                <div><dt>Ngôn ngữ</dt><dd>{text(selected.language)}</dd></div>
                <div><dt>EMS</dt><dd>{text(selected.emsStatusCode)} · {text(selected.emsStatusLabel)}</dd></div>
                <div><dt>Số quyết định EMS</dt><dd>{text(selected.emsDecisionNumber)}</dd></div>
                <div><dt>EMS cập nhật</dt><dd>{formatDate(selected.emsStatusUpdatedAt)}</dd></div>
                <div><dt>Tạo lúc</dt><dd>{formatDate(selected.createdAt)}</dd></div>
                <div><dt>Ghi chú</dt><dd>{text(selected.note)}</dd></div>
                <div><dt>Vùng cắt ảnh</dt><dd className="mono">{cropValue(selected.photoCrop)}</dd></div>
                <div className="external-detail-wide"><dt>Ảnh nguồn</dt><dd>{selected.photoUrl ? <a href={selected.photoUrl} target="_blank" rel="noreferrer">Mở ảnh nguồn <ExternalLink size={14} /></a> : "—"}</dd></div>
              </dl>
            </div>
          )}
        </>
      )}
    </section>
  );
}
