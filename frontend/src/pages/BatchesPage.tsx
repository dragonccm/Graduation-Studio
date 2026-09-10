import { useCallback, useEffect, useState } from "react";
import { Download, Layers3, ServerCog } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { PageHeader } from "../components/PageHeader";
import { BatchConfiguration } from "../features/batches/BatchConfiguration";
import { BatchTable } from "../features/batches/BatchTable";
import { useWorkflow } from "../features/workflow/WorkflowProvider";
import { api } from "../services/apiClient";

export function BatchesPage() {
  const { campaign, batches, setBatches, clearBatches } = useWorkflow();
  const navigate = useNavigate();
  const [busyId, setBusyId] = useState("");
  const [starting, setStarting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [rescueUrl, setRescueUrl] = useState("");
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    if (!campaign?.id) return;
    try {
      setBatches(await api.listBatches(campaign.id));
      setError("");
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Không đọc được trạng thái lô.",
      );
    }
  }, [campaign?.id, setBatches]);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  const isRunning = batches.some((batch) =>
    ["queued", "processing"].includes(batch.status),
  );
  useEffect(() => {
    if (!isRunning) return;
    const timer = window.setInterval(() => void refresh(), 4000);
    return () => window.clearInterval(timer);
  }, [isRunning, refresh]);

  const startAll = async () => {
    if (!campaign?.id) return;
    try {
      setStarting(true);
      setError("");
      await api.startAllBatches(campaign.id);
      await refresh();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Không gửi được lô vào hàng đợi.",
      );
    } finally {
      setStarting(false);
    }
  };
  const recoverInterrupted = async () => {
    try {
      setRecovering(true);
      setError("");
      await api.recoverGenerationQueue(campaign?.id);
      await refresh();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Không khôi phục được các tác vụ dở dang.",
      );
    } finally {
      setRecovering(false);
    }
  };
  const syncNewStudents = async () => {
    if (!campaign?.id) return;
    try {
      setSyncing(true);
      setError("");
      const result = await api.syncNewStudentsIntoBatches(campaign.id);
      if (!result.added)
        setError(result.reason ?? "Chưa có sinh viên mới đủ điều kiện để thêm vào lô.");
      await refresh();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Không thể đồng bộ sinh viên mới vào lô.",
      );
    } finally {
      setSyncing(false);
    }
  };
  const createRescuePackage = async () => {
    if (!campaign?.id) return;
    try {
      setExporting(true);
      setError("");
      const result = await api.createExport(campaign.id);
      setRescueUrl(result.url);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Không xuất được gói dữ liệu tại điểm lỗi.",
      );
    } finally {
      setExporting(false);
    }
  };
  const changeBatch = async (
    id: string,
    action: "pause" | "resume" | "retry",
  ) => {
    try {
      setBusyId(id);
      setError("");
      await (action === "pause"
        ? api.pauseBatch(id)
        : action === "resume"
          ? api.resumeBatch(id)
          : api.startBatch(id));
      await refresh();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Không đổi được trạng thái lô.",
      );
    } finally {
      setBusyId("");
    }
  };

  const pauseAll = async () => {
    const active = batches.filter((b) => ["queued", "processing"].includes(b.status));
    if (!active.length) return;
    try {
      setBusyId("all");
      setError("");
      for (const b of active) {
        await api.pauseBatch(b.id);
      }
      await refresh();
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Không tạm dừng được tất cả các lô.",
      );
    } finally {
      setBusyId("");
    }
  };

  const resumeAll = async () => {
    const paused = batches.filter((b) => b.status === "paused");
    if (!paused.length) return;
    try {
      setBusyId("all");
      setError("");
      for (const b of paused) {
        await api.resumeBatch(b.id);
      }
      await refresh();
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Không tiếp tục được tất cả các lô.",
      );
    } finally {
      setBusyId("");
    }
  };
  const total = batches.reduce(
    (sum, batch) => sum + (batch.size ?? batch.studentIds.length),
    0,
  );
  const completedBannerBatches = batches.some(
    (batch) =>
      batch.kind === "BANNER" &&
      (batch.completed ?? 0) > 0,
  );
  const hasReadyBatches = batches.some((batch) =>
    ["ready", "failed", "paused"].includes(batch.status),
  );

  if (!batches.length)
    return (
      <section className="page-surface">
        <PageHeader
          eyebrow="BƯỚC 5"
          title="Chia lô tạo ảnh"
          description="Mỗi lô tối đa 200 sinh viên để dễ theo dõi, tạm dừng và chạy lại."
        />
        <div className="empty-state">
          <Layers3 size={40} />
          <h2>Chưa có lô nào</h2>
          <p>Hãy hoàn tất bước kiểm tra dữ liệu để tạo lô trên máy chủ.</p>
          <button
            className="secondary-button"
            onClick={() => navigate("/preflight")}
          >
            Quay lại kiểm tra dữ liệu
          </button>
        </div>
      </section>
    );

  return (
    <section className="page-surface">
      <PageHeader
        eyebrow="BƯỚC 5"
        title="Lô tạo ảnh"
        description="Tiến độ được lưu bền trong hệ thống. Nếu API tạo ảnh gián đoạn, ảnh đã xong vẫn giữ nguyên và có thể khôi phục phần lỗi khi API hoạt động lại."
        aside={
          <span className="page-chip">
            {batches.length} lô · {total.toLocaleString("vi-VN")} ảnh
          </span>
        }
      />
      <BatchConfiguration />
      <BatchTable
        batches={batches}
        busyId={busyId}
        onPause={(id) => void changeBatch(id, "pause")}
        onResume={(id) => void changeBatch(id, "resume")}
        onRetry={(id) => void changeBatch(id, "retry")}
        onPauseAll={() => void pauseAll()}
        onResumeAll={() => void resumeAll()}
      />
      <div className="readiness-notice">
        <ServerCog size={20} />
        <div>
          <strong>Job và mã task provider được lưu bền</strong>
          <span>
            Khi backend khởi động lại, các job dở dang được đối soát với BullMQ.
            Nút “Khôi phục phần lỗi” sẽ tiếp tục poll task cũ trước khi tạo ảnh mới.
          </span>
        </div>
        <div className="batch-footer-actions">
          {rescueUrl ? (
            <a className="secondary-button compact-button" href={rescueUrl} download>
              <Download size={16} /> Tải gói cứu hộ
            </a>
          ) : (
            <button
              className="secondary-button compact-button"
              disabled={exporting}
              onClick={() => void createRescuePackage()}
            >
              <Download size={16} /> {exporting ? "Đang đóng gói..." : "Xuất dữ liệu tại điểm này"}
            </button>
          )}
          <button
            className="secondary-button compact-button"
            disabled={recovering}
            onClick={() => void recoverInterrupted()}
          >
            {recovering ? "Đang khôi phục..." : "Khôi phục tác vụ dở dang"}
          </button>
          <button
            className="secondary-button compact-button"
            disabled={syncing}
            onClick={() => void syncNewStudents()}
            title="Thêm ngay sinh viên mới đủ điều kiện vào lô đang chạy; chỉ tạo lô bổ sung nếu lô hiện tại đã đủ 200 người"
          >
            {syncing ? "Đang đồng bộ..." : "Thêm sinh viên mới vào lô"}
          </button>
        </div>
      </div>
      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}
      <footer className="form-actions">
        <button
          className="secondary-button"
          onClick={() => {
            clearBatches();
            navigate("/preflight");
          }}
        >
          ← Xem lại dữ liệu
        </button>
        <div className="batch-footer-actions">
          {hasReadyBatches && (
            <button
              className="secondary-button"
              disabled={starting || isRunning}
              onClick={startAll}
            >
              {starting
                ? "Đang đưa vào hàng đợi..."
                : isRunning
                  ? "Hệ thống đang tạo ảnh"
                  : "Chạy lô còn lại"}
            </button>
          )}
          {completedBannerBatches && (
            <button
              className="primary-button"
              onClick={() => navigate("/review")}
            >
              Duyệt banner →
            </button>
          )}
          {!hasReadyBatches && !completedBannerBatches && (
            <button className="primary-button" disabled>
              {isRunning ? "Hệ thống đang tạo ảnh" : "Chờ lô sẵn sàng"}
            </button>
          )}
        </div>
      </footer>
    </section>
  );
}
