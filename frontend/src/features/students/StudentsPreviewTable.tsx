import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, FileSpreadsheet } from "lucide-react";
import type { StudentRecord } from "../workflow/types";

const PAGE_SIZES = [25, 50, 100] as const;

function StudentPhotoThumbnail({
  photoUrl,
  fullName,
}: {
  photoUrl?: string | null;
  fullName: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => setFailed(false), [photoUrl]);

  if (!photoUrl || failed) {
    return <span className="student-photo-empty">Chưa có ảnh</span>;
  }

  return (
    <a
      className="student-photo-thumbnail"
      href={photoUrl}
      target="_blank"
      rel="noreferrer"
      title="Mở ảnh đăng ký"
    >
      <img
        src={photoUrl}
        alt={`Ảnh đăng ký của ${fullName}`}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
      />
    </a>
  );
}

export function StudentsPreviewTable({
  students,
}: {
  students: StudentRecord[];
}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<(typeof PAGE_SIZES)[number]>(50);
  const totalPages = Math.max(1, Math.ceil(students.length / pageSize));
  const visibleStudents = useMemo(
    () => students.slice((page - 1) * pageSize, page * pageSize),
    [page, pageSize, students],
  );
  const firstItem = students.length === 0 ? 0 : (page - 1) * pageSize + 1;
  const lastItem = Math.min(page * pageSize, students.length);

  useEffect(() => {
    setPage((currentPage) => Math.min(currentPage, totalPages));
  }, [totalPages]);

  const changePageSize = (nextPageSize: (typeof PAGE_SIZES)[number]) => {
    setPageSize(nextPageSize);
    setPage(1);
  };

  return (
    <div className="data-section imported-students-preview">
      <div className="section-heading">
        <div>
          <FileSpreadsheet size={20} />
          <div>
            <strong>Danh sách sinh viên sẽ được xử lý</strong>
            <span>
              {students.length.toLocaleString("vi-VN")} sinh viên đã xác nhận cho phép chỉnh sửa ảnh.
            </span>
          </div>
        </div>
        <label className="table-page-size">
          <span>Hiển thị</span>
          <select
            value={pageSize}
            onChange={(event) => changePageSize(Number(event.target.value) as (typeof PAGE_SIZES)[number])}
            aria-label="Số sinh viên hiển thị mỗi trang"
          >
            {PAGE_SIZES.map((size) => <option key={size} value={size}>{size} dòng</option>)}
          </select>
        </label>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Mã sinh viên</th>
              <th>Họ và tên</th>
              <th>Ảnh đăng ký</th>
              <th>Lớp</th>
              <th>Ngành / khóa</th>
              <th>Ảnh blouse</th>
              <th>Ảnh cử nhân</th>
              <th>Đồng thuận</th>
            </tr>
          </thead>
          <tbody>
            {visibleStudents.map((student) => (
              <tr key={student.id}>
                <td className="mono">{student.studentCode}</td>
                <td>{student.fullName}</td>
                <td><StudentPhotoThumbnail photoUrl={student.photoUrl} fullName={student.fullName} /></td>
                <td>{student.className}</td>
                <td>
                  <span className="student-faculty">{student.major || "Chưa có thông tin ngành"}</span>
                  <span className="student-major">
                    {student.cohortYear ? `Khóa ${student.cohortYear}` : "Chưa có thông tin khóa"}
                  </span>
                </td>
                <td>{student.blouseFileName || "—"}</td>
                <td>{student.graduationFileName || "—"}</td>
                <td>
                  <span className={`status-text ${student.consentConfirmed ? "success" : "danger"}`}>
                    {student.consentConfirmed ? "Đã xác nhận" : "Chưa xác nhận"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <footer className="table-footer imported-students-footer">
        <span>
          Hiển thị {firstItem.toLocaleString("vi-VN")}–{lastItem.toLocaleString("vi-VN")} / {students.length.toLocaleString("vi-VN")} sinh viên · trang {page}/{totalPages}
        </span>
        <div className="pagination-actions">
          <button type="button" className="secondary-button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>
            <ChevronLeft size={16} /> Trước
          </button>
          <button type="button" className="secondary-button" disabled={page >= totalPages} onClick={() => setPage((value) => value + 1)}>
            Sau <ChevronRight size={16} />
          </button>
        </div>
      </footer>
    </div>
  );
}
