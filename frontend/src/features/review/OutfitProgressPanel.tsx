import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  Download,
  FileImage,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  UserPlus,
} from "lucide-react";
import { api } from "../../services/apiClient";
import { MaterialButton } from "../../components/MaterialButton";
import { MaterialLinearProgress } from "../../components/MaterialLinearProgress";
import { Link } from "react-router-dom";
import type { BatchRecord } from "../workflow/types";

type Props = {
  campaignId: string;
  /** Hiện nút xuất Excel trong thanh hành động cuối panel. */
  onExport?: () => void;
  exporting?: boolean;
};

/** Khối theo dõi lô ghép lễ phục — đặt trên trang Duyệt ảnh. */
export function OutfitProgressPanel({
  campaignId,
  onExport,
  exporting = false,
}: Props) {
  const [batches, setBatches] = useState<BatchRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [cutout, setCutout] = useState<{ total: number; completed: number; pending: number } | null>(null);

  const tracking = useMemo(
    () => ({
      total: batches.reduce((sum, batch) => sum + (batch.size ?? 0), 0),
      completed: batches.reduce((sum, batch) => sum + (batch.completed ?? 0), 0),
      failed: batches.reduce((sum, batch) => sum + (batch.failed ?? 0), 0),
      pending: batches.reduce((sum, batch) => sum + (batch.pending ?? 0), 0),
    }),
    [batches],
  );

  const loadTracking = useCallback(
    async (silent = false) => {
      try {
        if (!silent) setLoading(true);
        const [next, cutoutStatus] = await Promise.all([
          api.listOutfitBatches(campaignId),
          api.cutoutStatus(campaignId),
        ]);
        setBatches(next);
        setCutout(cutoutStatus);
        setUpdatedAt(new Date());
      } catch (reason) {
        setError(
          reason instanceof Error
            ? reason.message
            : "Không tải được tiến độ lô.",
        );
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [campaignId],
  );

  useEffect(() => {
    void loadTracking();
    const timer = window.setInterval(() => void loadTracking(true), 8000);
    return () => window.clearInterval(timer);
  }, [loadTracking]);

  const run = async (work: () => Promise<string>) => {
    try {
      setBusy(true);
      setError("");
      setMessage(await work());
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Thao tác không thành công.",
      );
    } finally {
      setBusy(false);
    }
  };

  const controlBatch = (id: string, action: "pause" | "resume" | "retry") =>
    void run(async () => {
      if (action === "pause") await api.pauseBatch(id);
      else if (action === "resume") await api.resumeBatch(id);
      else await api.startBatch(id);
      await loadTracking();
      return action === "pause"
        ? "Đã tạm dừng lô lễ phục."
        : action === "resume"
          ? "Đã tiếp tục lô lễ phục."
          : "Đã đưa lại phần lỗi vào hàng đợi.";
    });

  return (
    <aside className="tryon-tracker review-progress-panel" aria-live="polite">
      <div className="tryon-tracker-heading">
        <div>
          <span>TIẾN ĐỘ</span>
          <strong>Lô ghép lễ phục</strong>
        </div>
        <MaterialButton
          type="button"
          className="icon-text-button"
          variant="text"
          disabled={loading}
          onClick={() => void loadTracking()}
        >
          <RefreshCw className={loading ? "spin" : ""} size={16} />{" "}
          {loading ? "Đang tải…" : "Làm mới"}
        </MaterialButton>
      </div>

      {cutout && (
        <div className="cutout-progress-status">
          <div>
            <span>TÁCH NỀN TOÀN BỘ ẢNH NGUỒN</span>
            <strong>{cutout.completed.toLocaleString("vi-VN")} / {cutout.total.toLocaleString("vi-VN")} đã xong</strong>
          </div>
          <span>{cutout.pending.toLocaleString("vi-VN")} đang chờ hoặc xử lý · <Link to="/cutout-review">Duyệt ảnh tách nền</Link></span>
        </div>
      )}

      <div className="tryon-tracker-freshness">
        {loading && !updatedAt ? (
          <>
            <Loader2 className="spin" size={13} /> Đang lấy số liệu…
          </>
        ) : updatedAt ? (
          `Cập nhật ${updatedAt.toLocaleTimeString("vi-VN")} · tự làm mới mỗi 8 giây`
        ) : (
          "Chưa có số liệu."
        )}
      </div>

      {(message || error) && (
        <div
          className={`tryon-feedback review-progress-feedback${error ? " is-error" : ""}`}
          role="status"
        >
          <span>{error || message}</span>
          <button
            type="button"
            className="tryon-feedback-dismiss"
            onClick={() => {
              setMessage("");
              setError("");
            }}
          >
            Đóng
          </button>
        </div>
      )}

      {!updatedAt && loading ? (
        <div className="tryon-tracker-empty">Đang tải tiến độ các lô…</div>
      ) : (
        <>
          <div className="tryon-tracker-summary">
            <div>
              <strong>{tracking.completed.toLocaleString("vi-VN")}</strong>
              <span>đã tạo xong</span>
            </div>
            <div>
              <strong>{tracking.pending.toLocaleString("vi-VN")}</strong>
              <span>còn chờ</span>
            </div>
            <div>
              <strong>{tracking.failed.toLocaleString("vi-VN")}</strong>
              <span>ảnh lỗi</span>
            </div>
            <div>
              <strong>{tracking.total.toLocaleString("vi-VN")}</strong>
              <span>tổng trong lô</span>
            </div>
          </div>

          {batches.length ? (
            <div className="tryon-batch-list">
              {batches.map((batch) => {
                const total = batch.size ?? 0;
                const complete = batch.completed ?? 0;
                const failed = batch.failed ?? 0;
                const pending =
                  batch.pending ?? Math.max(0, total - complete - failed);
                const ratio = total
                  ? complete >= total
                    ? 100
                    : Math.min(99, Math.floor((complete / total) * 100))
                  : 0;
                const label =
                  batch.status === "processing"
                    ? "Đang tạo"
                    : batch.status === "completed"
                      ? "Đã tạo xong"
                      : batch.status === "queued"
                        ? "Đang chờ"
                        : batch.status === "failed"
                          ? "Có ảnh lỗi"
                          : batch.status === "paused"
                            ? "Tạm dừng"
                            : batch.status === "ready"
                              ? "Sẵn sàng"
                              : batch.status;
                return (
                  <div className="tryon-batch-row" key={batch.id}>
                    <div>
                      <strong>{batch.name}</strong>
                      <span>
                        {complete.toLocaleString("vi-VN")} /{" "}
                        {total.toLocaleString("vi-VN")} ảnh
                        {pending
                          ? ` · ${pending.toLocaleString("vi-VN")} chờ`
                          : ""}
                        {failed
                          ? ` · ${failed.toLocaleString("vi-VN")} lỗi`
                          : ""}
                      </span>
                    </div>
                    <div className="tryon-batch-progress">
                      <MaterialLinearProgress
                        value={ratio / 100}
                        label={`${batch.name}: ${ratio}% hoàn thành`}
                      />
                      <span>{ratio}%</span>
                    </div>
                    <em className={`batch-status ${batch.status}`}>{label}</em>
                    {["queued", "processing"].includes(batch.status) ? (
                      <MaterialButton
                        className="tracker-row-action"
                        variant="text"
                        disabled={busy}
                        onClick={() => controlBatch(batch.id, "pause")}
                      >
                        <Pause size={14} /> Tạm dừng
                      </MaterialButton>
                    ) : batch.status === "paused" ? (
                      <MaterialButton
                        className="tracker-row-action"
                        variant="text"
                        disabled={busy}
                        onClick={() => controlBatch(batch.id, "resume")}
                      >
                        <Play size={14} /> Tiếp tục
                      </MaterialButton>
                    ) : batch.status === "failed" ? (
                      <MaterialButton
                        className="tracker-row-action"
                        variant="text"
                        disabled={busy}
                        onClick={() => controlBatch(batch.id, "retry")}
                      >
                        <RotateCcw size={14} /> Tạo lại lỗi
                      </MaterialButton>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="tryon-tracker-empty">
              Chưa có lô lễ phục. Vào <b>Ghép lễ phục</b> để nhập nguồn và chạy
              tạo ảnh.
            </div>
          )}
        </>
      )}

      {onExport && (
        <div className="tryon-next-bar">
          <MaterialButton
            type="button"
            className="secondary-button"
            variant="outlined"
            disabled={exporting || tracking.completed === 0}
            onClick={onExport}
          >
            <Download size={16} />{" "}
            {exporting ? "Đang xuất…" : "Xuất Excel & ảnh"}
          </MaterialButton>
        </div>
      )}

      <details
        className="tryon-advanced"
        open={advancedOpen}
        onToggle={(event) =>
          setAdvancedOpen((event.target as HTMLDetailsElement).open)
        }
      >
        <summary>
          <ChevronDown size={16} /> Thao tác nâng cao
          <small>Nạp thêm · Khôi phục · Dùng ảnh gốc</small>
        </summary>
        <div className="tryon-advanced-actions">
          <MaterialButton
            type="button"
            className="icon-text-button"
            variant="text"
            disabled={busy || loading}
            onClick={() =>
              void run(async () => {
                const r = await api.syncNewGraduation(campaignId);
                await loadTracking();
                return r.newJobs
                  ? `Đã nạp ${r.imported.toLocaleString("vi-VN")} SV mới, chèn ${r.newJobs.toLocaleString("vi-VN")} ảnh.`
                  : r.message;
              })
            }
          >
            <UserPlus size={16} /> Nạp thêm từ API
          </MaterialButton>
          <MaterialButton
            type="button"
            className="icon-text-button"
            variant="text"
            disabled={busy || loading}
            onClick={() =>
              void run(async () => {
                const result = await api.recoverGenerationQueue(campaignId);
                await loadTracking();
                return result.requeued
                  ? `Đã khôi phục ${result.requeued} tác vụ dở dang.`
                  : "Không có tác vụ dở dang cần khôi phục.";
              })
            }
          >
            <RotateCcw size={16} /> Khôi phục hàng đợi
          </MaterialButton>
          <MaterialButton
            type="button"
            className="icon-text-button danger"
            variant="text"
            disabled={busy || loading || !tracking.pending}
            onClick={() => {
              if (
                !window.confirm(
                  `Đưa ảnh gốc của ${tracking.pending.toLocaleString("vi-VN")} sinh viên chưa có ảnh ghép thẳng qua hàng duyệt?\n\nCác ảnh này sẽ KHÔNG được tạo bằng AI nữa.`,
                )
              )
                return;
              void run(async () => {
                const r = await api.useOriginalForPendingOutfits(campaignId);
                await loadTracking();
                return r.errors.length
                  ? `${r.message} ${r.errors.length} ảnh gốc lỗi.`
                  : r.running
                    ? `${r.message} Bỏ qua ${r.running} ảnh đang tạo dở.`
                    : r.message;
              });
            }}
          >
            <FileImage size={16} /> Dùng ảnh gốc, khỏi tạo AI
          </MaterialButton>
        </div>
      </details>
    </aside>
  );
}
