import { Layers3, Pause, Play, RotateCcw } from "lucide-react";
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
}: {
  batches: BatchRecord[];
  busyId?: string;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onRetry: (id: string) => void;
}) {
  let start = 0;
  return (
    <div className="data-section grow">
      <div className="section-heading">
        <div>
          <Layers3 size={20} />
          <strong>Danh sách lô trên máy chủ</strong>
        </div>
        <span>Tự cập nhật mỗi 4 giây khi đang chạy</span>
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
                    <span
                      className={`status-pill ${batch.status === "completed" ? "success" : batch.status === "failed" ? "danger" : "neutral"}`}
                    >
                      {labels[batch.status]}
                    </span>
                  </td>
                  <td>
                    {["queued", "processing"].includes(batch.status) && (
                      <button
                        className="table-action"
                        disabled={busyId === batch.id}
                        onClick={() => onPause(batch.id)}
                      >
                        <Pause size={15} /> Tạm dừng
                      </button>
                    )}
                    {batch.status === "paused" && (
                      <button
                        className="table-action"
                        disabled={busyId === batch.id}
                        onClick={() => onResume(batch.id)}
                      >
                        <Play size={15} /> Tiếp tục
                      </button>
                    )}
                    {batch.status === "failed" && (
                      <button
                        className="table-action"
                        disabled={busyId === batch.id}
                        onClick={() => onRetry(batch.id)}
                      >
                        <RotateCcw size={15} /> Khôi phục phần lỗi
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
