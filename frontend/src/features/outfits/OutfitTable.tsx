import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import type {
  OutfitOverview,
  OutfitRole,
  OutfitState,
  OutfitStudent,
} from "../../services/apiClient";
import { OutfitPhotoCell } from "./OutfitPhotoCell";
import { STATE_LABEL } from "./labels";

type Filter = OutfitState | "all";

const FILTERS: Filter[] = [
  "all",
  "no_photo",
];

const STATE_PILL: Record<OutfitState, string> = {
  ready: "success",
  needs_label: "neutral",
  needs_synthesis: "neutral",
  no_photo: "danger",
};

export function OutfitTable({
  items,
  overview,
  total,
  page,
  pageSize,
  filter,
  search,
  busy,
  pendingPhotoIds,
  onFilter,
  onSearch,
  onPage,
  onLabel,
}: {
  items: OutfitStudent[];
  overview: OutfitOverview;
  total: number;
  page: number;
  pageSize: number;
  filter: Filter;
  search: string;
  busy: boolean;
  pendingPhotoIds: Set<string>;
  onFilter: (filter: Filter) => void;
  onSearch: (search: string) => void;
  onPage: (page: number) => void;
  onLabel: (photoId: string, role: OutfitRole) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const counts: Record<Filter, number> = {
    all: overview.total,
    needs_label: overview.needs_label,
    needs_synthesis: overview.needs_synthesis,
    ready: overview.ready,
    no_photo: overview.no_photo,
  };

  return (
    <div className="data-section grow">
      <div className="table-toolbar">
        <div className="segmented-control" aria-label="Lọc hồ sơ theo trạng thái ảnh nguồn">
          {FILTERS.map((value) => (
            <button
              key={value}
              className={filter === value ? "active" : ""}
              onClick={() => onFilter(value)}
            >
              {value === "all" ? "Tất cả" : STATE_LABEL[value]}{" "}
              <span>{counts[value].toLocaleString("vi-VN")}</span>
            </button>
          ))}
        </div>
        <label className="search-field">
          <Search size={18} />
          <input
            value={search}
            onChange={(event) => onSearch(event.target.value)}
            placeholder="Tìm mã, tên hoặc lớp"
          />
        </label>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Mã sinh viên</th>
              <th>Họ và tên</th>
              <th>Lớp</th>
              <th>Ảnh sinh viên đã nộp</th>
              <th>Việc cần làm</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td className="mono">{item.studentCode}</td>
                <td>{item.fullName}</td>
                <td>{item.className}</td>
                <td>
                  {item.photos.length ? (
                    <div className="outfit-photo-row">
                      {item.photos.map((photo) => (
                        <OutfitPhotoCell
                          key={photo.id}
                          photo={photo}
                          disabled={busy || pendingPhotoIds.has(photo.id)}
                          onLabel={onLabel}
                        />
                      ))}
                    </div>
                  ) : (
                    <span className="student-photo-empty">Chưa nộp</span>
                  )}
                </td>
                <td>
                  <span className={`status-pill ${item.photos.length ? "success" : STATE_PILL[item.state]}`}>
                    {item.photos.length ? "Sẵn sàng tạo banner" : STATE_LABEL[item.state]}
                  </span>
                  <small className="external-subline">
                    {item.photos.length
                      ? "Dùng ảnh gốc để nhận diện; không cần ghép áo trung gian."
                      : "Cần tải ít nhất một ảnh gốc của sinh viên."}
                  </small>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!items.length && (
          <div className="table-empty">Không có hồ sơ phù hợp với bộ lọc.</div>
        )}
      </div>
      <div className="table-footer">
        <span>
          Hiển thị {items.length ? (page - 1) * pageSize + 1 : 0}–
          {Math.min(page * pageSize, total)} trong{" "}
          {total.toLocaleString("vi-VN")} hồ sơ
        </span>
        <div className="pagination">
          <button
            aria-label="Trang trước"
            disabled={page === 1}
            onClick={() => onPage(page - 1)}
          >
            <ChevronLeft size={18} />
          </button>
          <strong>
            Trang {page} / {totalPages}
          </strong>
          <button
            aria-label="Trang sau"
            disabled={page >= totalPages}
            onClick={() => onPage(page + 1)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
    </div>
  );
}
