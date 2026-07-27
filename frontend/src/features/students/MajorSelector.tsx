import { Stethoscope } from "lucide-react";
import type { MajorGroup } from "../../services/apiClient";

/**
 * Chọn khối ngành cần nhập. Ngành được gom theo tên đã chuẩn hóa, nên các cách
 * viết khác nhau của cùng một ngành nằm chung một dòng — chọn một lần là đủ,
 * không bỏ sót sinh viên vì lỗi nhập liệu ở dữ liệu nguồn.
 */
export function MajorSelector({
  majors,
  selected,
  disabled,
  onToggle,
  onSelect,
}: {
  majors: MajorGroup[];
  selected: Set<string>;
  disabled: boolean;
  onToggle: (key: string) => void;
  onSelect: (keys: string[]) => void;
}) {
  const withStudents = majors.filter((major) => major.eligible > 0);
  const suggested = withStudents.filter((major) => major.suggested);
  const chosen = withStudents.filter((major) => selected.has(major.key));
  const total = chosen.reduce((sum, major) => sum + major.eligible, 0);

  return (
    <div className="data-section">
      <div className="table-toolbar">
        <div>
          <strong className="field-title">Ngành cần nhập</strong>
          <small className="external-subline">
            Đã chọn {chosen.length}/{withStudents.length} ngành ={" "}
            {total.toLocaleString("vi-VN")} sinh viên
          </small>
        </div>
        <div className="major-actions">
          <button
            type="button"
            className="row-detail-button"
            disabled={disabled}
            onClick={() => onSelect(suggested.map((major) => major.key))}
          >
            <Stethoscope size={14} /> Chỉ khối sức khỏe
          </button>
          <button
            type="button"
            className="row-detail-button"
            disabled={disabled}
            onClick={() => onSelect(withStudents.map((major) => major.key))}
          >
            Chọn tất cả
          </button>
          <button
            type="button"
            className="row-detail-button"
            disabled={disabled}
            onClick={() => onSelect([])}
          >
            Bỏ chọn hết
          </button>
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th className="major-check-column">Chọn</th>
              <th>Ngành</th>
              <th>Đủ điều kiện</th>
              <th>Tổng hồ sơ</th>
            </tr>
          </thead>
          <tbody>
            {withStudents.map((major) => (
              <tr key={major.key}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Chọn ngành ${major.label}`}
                    checked={selected.has(major.key)}
                    disabled={disabled}
                    onChange={() => onToggle(major.key)}
                  />
                </td>
                <td>
                  {major.label}
                  {major.suggested && (
                    <span className="status-pill neutral major-tag">Sức khỏe</span>
                  )}
                  {major.variants.length > 1 && (
                    <small className="external-subline">
                      Gộp {major.variants.length} cách viết: {major.variants.join(" · ")}
                    </small>
                  )}
                </td>
                <td className="mono">{major.eligible.toLocaleString("vi-VN")}</td>
                <td className="mono">{major.total.toLocaleString("vi-VN")}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!withStudents.length && (
          <div className="table-empty">
            Không ngành nào có sinh viên đủ điều kiện.
          </div>
        )}
      </div>
    </div>
  );
}
