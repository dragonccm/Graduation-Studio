import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import type { ReviewItem } from "../../services/apiClient";

const ITEMS_PER_PAGE = 10;

export function ReviewQueueStrip({
  items,
  current,
  onSelect,
}: {
  items: ReviewItem[];
  current: number;
  onSelect: (index: number) => void;
}) {
  const pageCount = Math.max(1, Math.ceil(items.length / ITEMS_PER_PAGE));
  const [page, setPage] = useState(() =>
    Math.floor(current / ITEMS_PER_PAGE),
  );

  useEffect(() => {
    setPage(Math.floor(current / ITEMS_PER_PAGE));
  }, [current]);

  const firstIndex = page * ITEMS_PER_PAGE;
  const pageItems = items.slice(firstIndex, firstIndex + ITEMS_PER_PAGE);
  const lastIndex = Math.min(firstIndex + pageItems.length, items.length);

  return (
    <section className="review-queue" aria-label="Danh sách banner chờ duyệt">
      <header className="review-queue-header">
        <div>
          <strong>Chọn banner cần duyệt</strong>
          <span>
            Ảnh {firstIndex + 1}–{lastIndex} trong {items.length}
          </span>
        </div>
        <div className="review-queue-pager">
          <button
            type="button"
            onClick={() => setPage((value) => Math.max(0, value - 1))}
            disabled={page === 0}
            aria-label="Trang ảnh trước"
          >
            <ChevronLeft size={16} />
          </button>
          <strong>
            Trang {page + 1} <small>/ {pageCount}</small>
          </strong>
          <button
            type="button"
            onClick={() =>
              setPage((value) => Math.min(pageCount - 1, value + 1))
            }
            disabled={page >= pageCount - 1}
            aria-label="Trang ảnh tiếp theo"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </header>
      <div className="review-queue-grid">
        {pageItems.map((item, offset) => {
          const index = firstIndex + offset;
          return (
            <button
              key={item.id}
              className={index === current ? "active" : ""}
              onClick={() => onSelect(index)}
              aria-label={`Xem banner ${index + 1}: ${item.student.fullName}`}
            >
              <img src={item.output?.url} alt="" loading="lazy" />
              <span>{item.student.studentCode}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
