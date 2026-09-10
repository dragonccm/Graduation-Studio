import { Layers3, Pause, Play, RotateCcw, AlertTriangle, Loader2 } from "lucide-react";
import type { BatchRecord } from "../workflow/types";
import { MAX_STUDENTS_PER_BATCH } from "../workflow/constants";

const labels: Record<BatchRecord["status"], string> = {
  ready: "Sẵn sàng",
  queued: "Đang chờ",
  processing: "Đang tạo ảnh",
  paused: "Đã tạm dừng",
  completed: "Đã tạo xong",
  failed: "Tạo thất bại",
};

export function BatchTable({
  batches,
  busyId,
  onPause,
  onResume,
  onRetry,
  onPauseAll,
  onResumeAll,
}: {
  batches: BatchRecord[];
  busyId?: string;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onRetry: (id: string) => void;
  onPauseAll?: () => void;
  onResumeAll?: () => void;
}) {
  let start = 0;
  const activeCount = batches.filter((b) => ["queued", "processing"].includes(b.status)).length;
  const pausedCount = batches.filter((b) => b.status === "paused").length;

  return (
    <div className="data-section grow">
      <div className="section-heading flex-between">
        <div className="section-title-wrap">
          <Layers3 size={20} />
          <strong>Danh sách lô trên máy chủ</strong>
          <span className="sub-text">Tự cập nhật mỗi 4 giây khi đang chạy</span>
        </div>
        <div className="bulk-batch-actions">
          {activeCount > 0 && onPauseAll && (
            <button
              className="secondary-button compact-button pause-all-btn"
              disabled={busyId === "all"}
              onClick={onPauseAll}
              title="Tạm dừng tất cả các lô đang chạy. Các ảnh đã sinh ra được bảo toàn 100%."
            >
              {busyId === "all" ? <Loader2 size={15} className="spin" /> : <Pause size={15} />}
              Tạm dừng tất cả ({activeCount})
            </button>
          )}
          {pausedCount > 0 && onResumeAll && (
            <button
              className="primary-button compact-button resume-all-btn"
              disabled={busyId === "all"}
              onClick={onResumeAll}
              title="Tiếp tục chạy lại tất cả các lô đang bị tạm dừng."
            >
              {busyId === "all" ? <Loader2 size={15} className="spin" /> : <Play size={15} />}
              Tiếp tục tất cả ({pausedCount})
            </button>
          )}
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Tên lô</th>
              <th>Khoảng hồ sơ</th>
              <th>Tiến độ</th>
              <th>Trạng thái</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {batches.map((batch) => {
              const size = batch.size ?? batch.studentIds.length;
              const from = start + 1;
              start += size;
              const successful = batch.completed ?? 0;
              const failed = batch.failed ?? 0;
              const isBusy = busyId === batch.id || busyId === "all";

              const statusClass =
                batch.status === "completed"
                  ? "success"
                  : batch.status === "failed"
                    ? "danger"
                    : batch.status === "paused"
                      ? "warning"
                      : batch.status === "processing" || batch.status === "queued"
                        ? "working"
                        : "neutral";

              return (
                <tr key={batch.id}>
                  <td>
                    <strong>{batch.name}</strong>
                  </td>
                  <td>
                    Hồ sơ {from}–{start || MAX_STUDENTS_PER_BATCH}
                  </td>
                  <td>
                    <div className="batch-progress">
                      <span>
                        <i
                          style={{
                            width: `${size ? Math.round((successful / size) * 100) : 0}%`,
                          }}
                        />
                      </span>
                      <small>
                        {successful} / {size} thành công
                        {failed > 0 ? ` · ${failed} lỗi` : ""}
                      </small>
                    </div>
                  </td>
                  <td>
                    <span className={`status-pill ${statusClass}`}>
                      {batch.status === "paused" && <AlertTriangle size={13} style={{ marginRight: 4 }} />}
                      {batch.status === "processing" && <Loader2 size={13} className="spin" style={{ marginRight: 4 }} />}
                      {labels[batch.status]}
                    </span>
                  </td>
                  <td>
                    {["queued", "processing"].includes(batch.status) && (
                      <button
                        className="table-action pause-btn"
                        disabled={isBusy}
                        onClick={() => onPause(batch.id)}
                        title="Tạm dừng lô này ngay lập tức. Dữ liệu đã tạo không bị ảnh hưởng."
                      >
                        {isBusy ? <Loader2 size={15} className="spin" /> : <Pause size={15} />} Tạm dừng
                      </button>
                    )}
                    {batch.status === "paused" && (
                      <button
                        className="table-action resume-btn"
                        disabled={isBusy}
                        onClick={() => onResume(batch.id)}
                        title="Tiếp tục chạy tạo ảnh cho lô này."
                      >
                        {isBusy ? <Loader2 size={15} className="spin" /> : <Play size={15} />} Tiếp tục
                      </button>
                    )}
                    {batch.status === "failed" && (
                      <button
                        className="table-action retry-btn"
                        disabled={isBusy}
                        onClick={() => onRetry(batch.id)}
                      >
                        {isBusy ? <Loader2 size={15} className="spin" /> : <RotateCcw size={15} />} Khôi phục phần lỗi
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
