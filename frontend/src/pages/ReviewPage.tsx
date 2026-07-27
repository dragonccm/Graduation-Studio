import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, Images, RotateCcw, Search } from "lucide-react";
import { PageHeader } from "../components/PageHeader";
import { RejectPanel } from "../features/review/RejectPanel";
import { ReviewActions } from "../features/review/ReviewActions";
import { ReviewAnalysisPanel } from "../features/review/ReviewAnalysisPanel";
import { ReviewQueueStrip } from "../features/review/ReviewQueueStrip";
import { ReviewViewer } from "../features/review/ReviewViewer";
import { useWorkflow } from "../features/workflow/WorkflowProvider";
import { api, isConflict, type ReviewComparison, type ReviewItem } from "../services/apiClient";

/** Bỏ dấu tiếng Việt + thường hóa để tìm kiếm không phân biệt dấu/hoa thường. */
function normalizeVi(value: string) {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

export function ReviewPage() {
  const [searchParams] = useSearchParams();
  const { campaign, recordApproval } = useWorkflow();
  const [tier, setTier] = useState<"quick" | "detailed" | "approved">("quick");
  const kind = searchParams.get("kind") === "outfit" ? "outfit" as const : "banner" as const;
  const subject = kind === "outfit" ? "ảnh lễ phục" : "banner";
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [total, setTotal] = useState(0);
  const [current, setCurrent] = useState(0);
  const [reviewed, setReviewed] = useState(0);
  // Số ảnh người khác đã nhận/duyệt mất trong phiên này — dùng nhiều người thì
  // đây là chuyện bình thường, báo nhẹ chứ không dựng lỗi.
  const [taken, setTaken] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [error, setError] = useState("");
  const [analysis, setAnalysis] = useState<ReviewComparison | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [search, setSearch] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Ảnh đang gửi quyết định lên máy chủ (đã ẩn khỏi hàng duyệt trên giao diện).
  // Dùng để không nạp lại trùng khi refetch trong lúc request còn bay.
  const pendingIds = useRef<Set<string>>(new Set());

  const load = useCallback(async () => {
    if (!campaign?.id) {
      // Không có đợt nào đang mở: dừng trạng thái tải thay vì treo vô hạn ở "Đang tải...".
      setItems([]);
      setTotal(0);
      setLoading(false);
      setError("Chưa mở đợt tốt nghiệp nào. Hãy chọn một đợt ở màn Tổng quan.");
      return;
    }
    try {
      setLoading(true);
      setError("");
      const result = await api.listReviews(campaign.id, tier, kind);
      // Bỏ những ảnh vừa duyệt còn đang gửi lên máy chủ để chúng không hiện lại.
      setItems(result.items.filter((entry) => !pendingIds.current.has(entry.id)));
      setTotal(result.total);
      setCurrent(0);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Không tải được hàng duyệt.",
      );
    } finally {
      setLoading(false);
    }
  }, [campaign?.id, kind, tier]);
  useEffect(() => {
    void load();
  }, [load]);

  // Tab "Đã duyệt" tải sẵn toàn bộ ảnh về nên lọc ngay tại client theo mã SV,
  // tên hoặc lớp (không dấu để gõ "duyen" khớp "Duyên").
  const displayItems = useMemo(() => {
    const q = normalizeVi(search.trim());
    if (tier !== "approved" || !q) return items;
    return items.filter(
      (it) =>
        normalizeVi(it.student.fullName).includes(q) ||
        it.student.studentCode.toLowerCase().includes(q) ||
        normalizeVi(it.student.className ?? "").includes(q),
    );
  }, [items, tier, search]);
  const item = displayItems[current];
  useEffect(() => {
    setAnalysis(null);
    setAnalysisError("");
    setAnalyzing(false);
  }, [item?.id]);
  // Về đầu danh sách khi đổi từ khóa hoặc đổi tab.
  useEffect(() => {
    setCurrent(0);
  }, [search, tier]);
  // Giữ con trỏ hợp lệ khi danh sách hiển thị co lại (lọc, đưa lại hàng duyệt).
  useEffect(() => {
    setCurrent((value) => Math.min(value, Math.max(0, displayItems.length - 1)));
  }, [displayItems.length]);
  const selectPrevious = useCallback(() => {
    setCurrent((value) => Math.max(0, value - 1));
  }, []);
  const selectNext = useCallback(() => {
    setCurrent((value) => Math.min(displayItems.length - 1, value + 1));
  }, [displayItems.length]);
  useEffect(() => {
    if (!item || tier === "approved") return;
    const id = item.id;
    // Chỉ khóa ảnh khi người duyệt dừng lại ≥350ms, tránh gọi máy chủ mỗi lần
    // lướt nhanh qua ảnh (giữ thao tác A/O/S mượt và giảm tải server).
    const timer = window.setTimeout(() => {
      void api.claimReview(id).catch((reason) => {
        // 409 = người khác đang duyệt đúng ảnh này. Bỏ ảnh khỏi danh sách của
        // mình để hai người không ngồi trên cùng một ảnh rồi tranh nhau lưu.
        if (isConflict(reason)) {
          setItems((list) => list.filter((entry) => entry.id !== id));
          setTaken((value) => value + 1);
          return;
        }
        /* Lướt nhanh có thể khóa hụt; im lặng để không chặn thao tác duyệt. */
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [item, tier]);

  const decide = useCallback(
    (
      decision: "APPROVED" | "REJECTED" | "SUSPICIOUS",
      reason?: string,
      useOriginal?: boolean,
    ) => {
      const target = item;
      const index = current;
      if (!target || pendingIds.current.has(target.id)) return;
      // Cập nhật lạc quan: chuyển sang ảnh kế ngay lập tức, không chờ máy chủ.
      pendingIds.current.add(target.id);
      setError("");
      setRejecting(false);
      if (decision === "APPROVED") recordApproval();
      const remaining = items.filter((entry) => entry.id !== target.id);
      setItems(remaining);
      setTotal((value) => Math.max(0, value - 1));
      setReviewed((value) => value + 1);
      setCurrent((value) => Math.min(value, Math.max(0, remaining.length - 1)));
      if (!remaining.length) window.setTimeout(() => void load(), 250);
      // Gọi API chạy nền; chỉ khi lỗi mới trả ảnh về đúng vị trí cũ.
      void api
        .decideReview(target.id, decision, reason, useOriginal)
        .then(() => {
          pendingIds.current.delete(target.id);
        })
        .catch((reasonValue) => {
          pendingIds.current.delete(target.id);
          // Người khác vừa duyệt xong ảnh này: kết quả của họ là đúng, giữ
          // nguyên việc ảnh đã rời hàng. Chỉ báo nhẹ, không trả ảnh về.
          if (isConflict(reasonValue)) {
            setTaken((value) => value + 1);
            setReviewed((value) => Math.max(0, value - 1));
            return;
          }
          setItems((list) => {
            if (list.some((entry) => entry.id === target.id)) return list;
            const copy = [...list];
            copy.splice(Math.min(index, copy.length), 0, target);
            return copy;
          });
          setTotal((value) => value + 1);
          setReviewed((value) => Math.max(0, value - 1));
          setError(
            reasonValue instanceof Error
              ? `Không lưu được ảnh của ${target.student.fullName}: ${reasonValue.message}. Đã trả ảnh lại hàng duyệt.`
              : "Không lưu được kết quả duyệt. Đã trả ảnh lại hàng duyệt.",
          );
        });
    },
    [current, item, items, load, recordApproval],
  );

  const uploadManual = useCallback(
    async (file: File) => {
      const target = item;
      if (!target || uploading) return;
      try {
        setUploading(true);
        setError("");
        const result = await api.uploadManualOutput(target.id, file);
        // Thay ảnh hiển thị tại chỗ; ảnh vẫn ở hàng duyệt để bấm Chấp nhận.
        setItems((list) =>
          list.map((entry) =>
            entry.id === target.id
              ? { ...entry, output: { id: result.output.id, url: result.output.url } }
              : entry,
          ),
        );
      } catch (reason) {
        setError(
          reason instanceof Error
            ? reason.message
            : "Không tải được ảnh thay thế.",
        );
      } finally {
        setUploading(false);
      }
    },
    [item, uploading],
  );

  const analyze = useCallback(async () => {
    if (!item || analyzing || busy) return;
    try {
      setAnalyzing(true);
      setAnalysisError("");
      setAnalysis(await api.analyzeBannerReview(item.id));
    } catch (reason) {
      setAnalysisError(
        reason instanceof Error
          ? reason.message
          : "Không thể phân tích ảnh lúc này.",
      );
    } finally {
      setAnalyzing(false);
    }
  }, [analyzing, busy, item]);

  const reopen = useCallback(async () => {
    if (!item || busy) return;
    try {
      setBusy(true);
      setError("");
      await api.reopenApprovedBanner(item.id);
      const remaining = items.filter((entry) => entry.id !== item.id);
      setItems(remaining);
      setTotal((value) => Math.max(0, value - 1));
      setCurrent((value) => Math.min(value, Math.max(0, remaining.length - 1)));
      if (!remaining.length) window.setTimeout(() => void load(), 250);
    } catch (reasonValue) {
      setError(reasonValue instanceof Error ? reasonValue.message : "Could not return banner to review.");
    } finally {
      setBusy(false);
    }
  }, [busy, item, items, load]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        rejecting ||
        tier === "approved"
      )
        return;
      if (event.key.toLowerCase() === "a") void decide("APPROVED");
      if (event.key.toLowerCase() === "o" && kind === "outfit")
        void decide("APPROVED", undefined, true);
      if (event.key.toLowerCase() === "s") void decide("SUSPICIOUS");
      if (event.key.toLowerCase() === "r") setRejecting(true);
      if (event.key === "ArrowRight" && displayItems.length)
        setCurrent((value) => (value + 1) % displayItems.length);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [decide, displayItems.length, kind, rejecting, tier]);

  return (
    <section className="page-surface review-page">
      <PageHeader
        eyebrow="BƯỚC 6"
        title={kind === "outfit" ? "Duyệt ảnh lễ phục" : "Duyệt banner hoàn chỉnh"}
        description={kind === "outfit" ? "Duyệt ảnh ghép lễ phục, gửi tạo lại theo ghi chú sửa và có thể kéo ảnh đã duyệt trở lại hàng duyệt." : "Đây là đầu ra cuối của quy trình. Đối chiếu mặt, màu lễ phục, mũ, tay và bố cục trước khi tải ảnh về."}
        aside={
          <div className="review-stats">
            <strong>{total.toLocaleString("vi-VN")}</strong>
            <span>ảnh đang chờ · đã duyệt {reviewed} trong phiên này</span>
          </div>
        }
      />
      <div className="review-mode-tabs" aria-label="Mức độ kiểm tra">
        <button
          className={tier === "quick" ? "active" : ""}
          onClick={() => setTier("quick")}
        >
          Lọc nhanh
        </button>
        <button
          className={tier === "detailed" ? "active" : ""}
          onClick={() => setTier("detailed")}
        >
          Soi kỹ
        </button>
        <button
          className={tier === "approved" ? "active" : ""}
          onClick={() => setTier("approved")}
        >
          Đã duyệt
        </button>
      </div>
      {tier === "approved" && !loading && (
        <div className="review-search">
          <Search size={17} />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Tìm trong ảnh đã duyệt: mã SV, họ tên hoặc lớp..."
            aria-label="Tìm ảnh đã duyệt"
          />
          {search.trim() && (
            <span>{displayItems.length.toLocaleString("vi-VN")} kết quả</span>
          )}
        </div>
      )}
      {taken > 0 && (
        <div className="progress-notice">
          {taken.toLocaleString("vi-VN")} ảnh đã được người duyệt khác xử lý nên
          được bỏ khỏi hàng của bạn. Đây là điều bình thường khi nhiều người cùng
          duyệt.
        </div>
      )}
      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}
      {loading ? (
        <div className="empty-state compact">
          <Images size={35} />
          <h2>Đang tải hàng duyệt...</h2>
        </div>
      ) : item ? (
        <>
          <div className="review-student">
            <div>
              <strong>{item.student.fullName}</strong>
              <span>
                {item.student.studentCode} · {item.student.className}
              </span>
            </div>
            <span>
              Ảnh {current + 1} / {displayItems.length}
              {tier === "approved" && search.trim()
                ? ` (lọc từ ${items.length})`
                : total > displayItems.length
                  ? ` (trong ${total} ảnh chờ)`
                  : ""}
            </span>
          </div>
          <div className="review-navigator" aria-label="Chuyển banner đang duyệt">
            <span>Điều hướng hàng duyệt</span>
            <div>
              <button
                type="button"
                onClick={selectPrevious}
                disabled={current === 0}
              >
                <ChevronLeft size={16} /> Ảnh trước
              </button>
              <strong>
                {current + 1} <small>/ {displayItems.length}</small>
              </strong>
              <button
                type="button"
                onClick={selectNext}
                disabled={current >= displayItems.length - 1}
              >
                Ảnh tiếp <ChevronRight size={16} />
              </button>
            </div>
          </div>
          <ReviewViewer item={item} tier={tier === "quick" ? "quick" : "detailed"} />
          {kind === "banner" && tier !== "approved" && <ReviewAnalysisPanel
            analysis={analysis}
            analyzing={analyzing}
            busy={busy}
            error={analysisError}
            onAnalyze={() => void analyze()}
            onRetry={() => {
              if (analysis?.retryInstruction)
                void decide("REJECTED", analysis.retryInstruction);
            }}
          />}
          {tier === "approved" ? (
            <div className="reopen-approved">
              <div>
                <strong>Duyệt lại {subject} này?</strong>
                <p>Ảnh sẽ quay lại hàng duyệt; file ảnh và lịch sử duyệt vẫn được giữ.</p>
              </div>
              <button type="button" className="reopen-approved-button" disabled={busy} onClick={() => void reopen()}>
                <RotateCcw size={16} /> Đưa lại hàng duyệt
              </button>
            </div>
          ) : rejecting ? (
            <RejectPanel
              busy={busy || analyzing}
              onCancel={() => setRejecting(false)}
              onConfirm={(reason) => void decide("REJECTED", reason)}
            />
          ) : (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void uploadManual(file);
                }}
              />
              <ReviewActions
                busy={busy || analyzing || uploading}
                onApprove={() => void decide("APPROVED")}
                onReject={() => setRejecting(true)}
                onSuspicious={() => void decide("SUSPICIOUS")}
                onUseOriginal={
                  kind === "outfit"
                    ? () => void decide("APPROVED", undefined, true)
                    : undefined
                }
                onUploadManual={
                  kind === "outfit"
                    ? () => fileInputRef.current?.click()
                    : undefined
                }
                uploading={uploading}
              />
            </>
          )}
          <ReviewQueueStrip
            items={displayItems}
            current={current}
            onSelect={setCurrent}
          />
        </>
      ) : (
        <div className="empty-state">
          <Images size={40} />
          <h2>
            {tier === "approved"
              ? search.trim()
                ? "Không tìm thấy ảnh khớp từ khóa"
                : "Chưa có ảnh đã duyệt"
              : tier === "quick"
                ? "Đã xử lý hết banner cần lọc nhanh"
                : "Không còn ảnh cần soi kỹ"}
          </h2>
          <p>
            {tier === "approved" && search.trim()
              ? `Không có ảnh đã duyệt nào khớp "${search.trim()}". Thử mã SV, họ tên hoặc lớp khác.`
              : "Hệ thống sẽ hiển thị thêm banner khi worker hoàn tất lô tiếp theo."}
          </p>
          {tier === "approved" && search.trim() && (
            <button className="secondary-button" onClick={() => setSearch("")}>
              Xóa tìm kiếm
            </button>
          )}
          {tier === "detailed" && (
            <button
              className="secondary-button"
              onClick={() => setTier("quick")}
            >
              Quay lại lọc nhanh
            </button>
          )}
        </div>
      )}
    </section>
  );
}
