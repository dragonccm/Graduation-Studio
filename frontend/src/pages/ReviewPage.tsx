import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Images,
  LayoutGrid,
  Maximize2,
  RotateCcw,
  Scissors,
  Search,
  Sparkles,
  UserRound,
  X,
  ZoomIn,
} from "lucide-react";
import { PageHeader } from "../components/PageHeader";
import { MaterialButton } from "../components/MaterialButton";
import { ImageModal, type ImageModalData } from "../components/ImageModal";
import { ImageEditorModal } from "../components/ImageEditorModal";
import { OutfitProgressPanel } from "../features/review/OutfitProgressPanel";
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

type CutoutItem = {
  id: string;
  studentCode: string;
  fullName: string;
  photoEditPreference?: string;
  originalUrl: string;
  sourceUrl?: string;
  cutoutUrl: string | null;
  isGenerationJob?: boolean;
  generationId?: string | null;
  assetId?: string;
  isOriginalChoice?: boolean;
};

export function ReviewPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { campaign, recordApproval } = useWorkflow();
  const [tier, setTier] = useState<"quick" | "detailed" | "cutout" | "approved">((searchParams.get("tier") as any) || "approved");
  const [viewMode, setViewMode] = useState<"gallery" | "single">((searchParams.get("view") as any) || "gallery");
  const kind = searchParams.get("kind") === "banner" ? "banner" as const : "outfit" as const;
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
  const [cutoutBusy, setCutoutBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Dữ liệu duyệt tách nền gộp chung
  const [cutoutItems, setCutoutItems] = useState<CutoutItem[]>([]);
  const [cutoutTotal, setCutoutTotal] = useState(0);
  const [cutoutPage, setCutoutPage] = useState(1);
  const [cutoutLoading, setCutoutLoading] = useState(false);
  const [showAllCutouts, setShowAllCutouts] = useState(false);
  const [selectedImageModal, setSelectedImageModal] = useState<ImageModalData | null>(null);
  const [editorData, setEditorData] = useState<ImageModalData | null>(null);
  const [rejectingItem, setRejectingItem] = useState<ReviewItem | null>(null);
  const [queuingCode, setQueuingCode] = useState<string | null>(null);

  const handleQueueSingleStudent = async (studentCode: string, fullName: string) => {
    if (!campaign?.id) return;
    try {
      setQueuingCode(studentCode);
      const res = await api.queueStudentForOutfit(campaign.id, studentCode);
      alert(res.message || `Đã đưa ${fullName} (${studentCode}) vào hàng đợi tạo ảnh AI.`);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Không thể đưa sinh viên vào hàng đợi.");
    } finally {
      setQueuingCode(null);
    }
  };

  // Dữ liệu và trạng thái Gallery tab Đã duyệt (5 cột)
  const [approvedPage, setApprovedPage] = useState(1);
  const [showAllApproved, setShowAllApproved] = useState(false);
  const [approvedViewType, setApprovedViewType] = useState<"outfit" | "cutout" | "original">("outfit");
  const [reopeningId, setReopeningId] = useState<string | null>(null);
  const approvedPageSize = 25; // 5 cột x 5 hàng = 25 ảnh mỗi trang

  // Ảnh đang gửi quyết định lên máy chủ (đã ẩn khỏi hàng duyệt trên giao diện).
  // Dùng để không nạp lại trùng khi refetch trong lúc request còn bay.
  const pendingIds = useRef<Set<string>>(new Set());

  const handleReopenItem = useCallback(
    async (jobId: string) => {
      if (busy || reopeningId) return;
      try {
        setReopeningId(jobId);
        setError("");
        await api.reopenApprovedBanner(jobId);
        setItems((prev) => prev.filter((it) => it.id !== jobId));
        setTotal((prev) => Math.max(0, prev - 1));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Không thể đưa ảnh lại hàng duyệt.");
      } finally {
        setReopeningId(null);
      }
    },
    [busy, reopeningId],
  );

  const handleTabChange = useCallback((nextTier: "quick" | "detailed" | "cutout" | "approved") => {
    setTier(nextTier);
    const p = new URLSearchParams(searchParams);
    p.set("tier", nextTier);
    setSearchParams(p, { replace: true });
  }, [searchParams, setSearchParams]);

  const handleViewModeChange = useCallback((nextMode: "gallery" | "single") => {
    setViewMode(nextMode);
    const p = new URLSearchParams(searchParams);
    p.set("view", nextMode);
    setSearchParams(p, { replace: true });
  }, [searchParams, setSearchParams]);

  const handleQuickCardDecide = useCallback(
    async (
      jobItem: ReviewItem,
      decision: "APPROVED" | "REJECTED" | "SUSPICIOUS",
      useOriginal?: boolean,
      reason?: string,
    ) => {
      if (busy) return;
      try {
        setBusy(true);
        setError("");
        await api.decideReview(jobItem.id, decision, reason, useOriginal);
        if (decision === "APPROVED") {
          setReviewed((v) => v + 1);
          recordApproval();
        }
        setItems((list) => list.filter((e) => e.id !== jobItem.id));
        setTotal((v) => Math.max(0, v - 1));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Không thể lưu quyết định duyệt.");
      } finally {
        setBusy(false);
      }
    },
    [busy, recordApproval],
  );

  const loadCutout = useCallback(async () => {
    if (!campaign?.id) return;
    try {
      setCutoutLoading(true);
      const pageSize = showAllCutouts ? 5000 : 24;
      const pageToLoad = showAllCutouts ? 1 : cutoutPage;
      const result = await api.sourceCutoutReview(campaign.id, pageToLoad, pageSize);
      setCutoutItems(result.items);
      setCutoutTotal(result.total);
    } catch {
      // Không chặn luồng
    } finally {
      setCutoutLoading(false);
    }
  }, [campaign?.id, cutoutPage, showAllCutouts]);

  useEffect(() => {
    if (tier === "cutout") {
      void loadCutout();
    }
  }, [loadCutout, tier]);

  const load = useCallback(async () => {
    if (tier === "cutout") return;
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
      const result = await api.listReviews(campaign.id, tier as "quick" | "detailed" | "approved", kind);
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

  // Lọc ngay tại client theo mã SV, tên hoặc lớp (không dấu để gõ "duyen" khớp "Duyên").
  const displayItems = useMemo(() => {
    const q = normalizeVi(search.trim());
    if (!q) return items;
    return items.filter(
      (it) =>
        normalizeVi(it.student.fullName).includes(q) ||
        it.student.studentCode.toLowerCase().includes(q) ||
        normalizeVi(it.student.className ?? "").includes(q),
    );
  }, [items, search]);

  const pagedApprovedItems = useMemo(() => {
    if (showAllApproved) return displayItems;
    const start = (approvedPage - 1) * approvedPageSize;
    return displayItems.slice(start, start + approvedPageSize);
  }, [displayItems, showAllApproved, approvedPage]);

  const totalApprovedPages = useMemo(() => {
    return Math.max(1, Math.ceil(displayItems.length / approvedPageSize));
  }, [displayItems.length]);

  useEffect(() => {
    setApprovedPage(1);
  }, [search]);

  const filteredCutoutItems = useMemo(() => {
    const q = normalizeVi(search.trim());
    if (!q) return cutoutItems;
    return cutoutItems.filter(
      (it) =>
        normalizeVi(it.fullName).includes(q) ||
        it.studentCode.toLowerCase().includes(q),
    );
  }, [cutoutItems, search]);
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

  const retryCutout = useCallback(async () => {
    const target = item;
    if (!target || cutoutBusy || !campaign?.id) return;
    try {
      setCutoutBusy(true);
      setError("");
      await api.retryCutout(target.id);
      const deadline = Date.now() + 120_000;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        const result = await api.listReviews(campaign.id, tier === "cutout" ? "quick" : tier, kind);
        const fresh = result.items.find((entry) => entry.id === target.id);
        if (fresh?.cutoutOutput) {
          setItems((list) =>
            list.map((entry) => (entry.id === target.id ? fresh : entry)),
          );
          return;
        }
      }
      setError(
        "Tách nền quá lâu — thử tải lại trang hoặc bấm Tách lại.",
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Không chạy lại được tách nền.",
      );
    } finally {
      setCutoutBusy(false);
    }
  }, [campaign?.id, cutoutBusy, item, kind, tier]);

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

  const exportGraduationPackage = useCallback(async () => {
    if (!campaign?.id || exporting) return;
    try {
      setExporting(true);
      setExportNotice("");
      setError("");
      const result = await api.createGraduationExport(campaign.id);
      const link = document.createElement("a");
      link.href = result.url;
      link.download = result.fileName;
      link.click();
      setExportNotice(
        `Đã xuất gói: ${result.students.toLocaleString("vi-VN")} sinh viên, ${result.generatedImages.toLocaleString("vi-VN")} ảnh.`,
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Không xuất được gói Excel & ảnh.",
      );
    } finally {
      setExporting(false);
    }
  }, [campaign?.id, exporting]);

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
        description={
          kind === "outfit"
            ? "Theo dõi lô tạo ảnh, duyệt kết quả, gửi tạo lại khi cần, rồi xuất Excel & ảnh."
            : "Đây là đầu ra cuối của quy trình. Đối chiếu mặt, màu lễ phục, mũ, tay và bố cục trước khi tải ảnh về."
        }
        aside={
          <div className="review-stats">
            <strong>{total.toLocaleString("vi-VN")}</strong>
            <span>
              ảnh đang chờ · đã duyệt {reviewed} trong phiên này
            </span>
          </div>
        }
      />
      {kind === "outfit" && campaign?.id && (
        <OutfitProgressPanel
          campaignId={campaign.id}
          exporting={exporting}
          onExport={() => void exportGraduationPackage()}
        />
      )}
      <div className="review-mode-tabs" aria-label="Mức độ kiểm tra" style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <MaterialButton
          className={tier === "quick" ? "active" : ""}
          variant={tier === "quick" ? "tonal" : "text"}
          onClick={() => handleTabChange("quick")}
        >
          Lọc nhanh
        </MaterialButton>
        <MaterialButton
          className={tier === "detailed" ? "active" : ""}
          variant={tier === "detailed" ? "tonal" : "text"}
          onClick={() => handleTabChange("detailed")}
        >
          Soi kỹ
        </MaterialButton>
        <MaterialButton
          className={tier === "cutout" ? "active" : ""}
          variant={tier === "cutout" ? "tonal" : "text"}
          onClick={() => handleTabChange("cutout")}
        >
          <Scissors size={14} style={{ marginRight: 6 }} />
          Ảnh tách nền {cutoutTotal > 0 ? `(${cutoutTotal.toLocaleString("vi-VN")})` : ""}
        </MaterialButton>
        <MaterialButton
          className={tier === "approved" ? "active" : ""}
          variant={tier === "approved" ? "tonal" : "text"}
          onClick={() => handleTabChange("approved")}
        >
          Đã duyệt
        </MaterialButton>

        {tier !== "cutout" && (
          <div style={{ marginLeft: "auto", display: "flex", gap: 6, alignItems: "center" }}>
            <button
              type="button"
              className={`secondary-button compact-button ${viewMode === "gallery" ? "active" : ""}`}
              onClick={() => handleViewModeChange("gallery")}
              title="Chuyển sang chế độ lưới 5 cột (Gallery)"
            >
              <LayoutGrid size={14} style={{ marginRight: 4 }} /> Lưới 5 cột
            </button>
            <button
              type="button"
              className={`secondary-button compact-button ${viewMode === "single" ? "active" : ""}`}
              onClick={() => handleViewModeChange("single")}
              title="Chuyển sang chế độ soi từng ảnh (Chi tiết)"
            >
              <Maximize2 size={14} style={{ marginRight: 4 }} /> Soi từng ảnh
            </button>
          </div>
        )}
      </div>
      {exportNotice && (
        <div className="progress-notice" role="status">
          {exportNotice}
        </div>
      )}
      <div className="review-search">
        <Search size={17} />
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={
            tier === "cutout"
              ? "Tìm kiếm ảnh tách nền: mã SV hoặc họ tên..."
              : tier === "approved"
                ? "Tìm trong ảnh đã duyệt: mã SV, họ tên hoặc lớp..."
                : "Tìm kiếm sinh viên cần duyệt: mã SV, họ tên hoặc lớp..."
          }
          aria-label="Tìm kiếm trong trang duyệt"
        />
        {search.trim() && (
          <span>
            {tier === "cutout"
              ? `${filteredCutoutItems.length.toLocaleString("vi-VN")} kết quả`
              : `${displayItems.length.toLocaleString("vi-VN")} kết quả`}
          </span>
        )}
      </div>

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
      {tier === "cutout" ? (
        <div className="cutout-review-container">
          <div className="cutout-review-summary">
            <Scissors size={18} />
            <span>
              <strong>{cutoutTotal.toLocaleString("vi-VN")}</strong> ảnh nguồn trong đợt này
            </span>

            <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
              <MaterialButton
                className={`secondary-button compact-button ${showAllCutouts ? "active" : ""}`}
                disabled={cutoutLoading}
                onClick={() => setShowAllCutouts((prev) => !prev)}
                title="Hiện toàn bộ danh sách không phân trang"
              >
                <Maximize2 size={14} style={{ marginRight: 4 }} />
                {showAllCutouts ? "Phân trang (24/trang)" : "Sổ hết ra (Xem tất cả)"}
              </MaterialButton>

              <MaterialButton
                className="secondary-button compact-button"
                disabled={cutoutLoading}
                onClick={() => void loadCutout()}
              >
                <RotateCcw size={14} style={{ marginRight: 4 }} /> Làm mới
              </MaterialButton>
            </div>

            <span style={{ marginLeft: 12 }}>
              {showAllCutouts
                ? `Hiển thị toàn bộ (${filteredCutoutItems.length})`
                : `Trang ${cutoutPage} / ${Math.max(1, Math.ceil(cutoutTotal / 24))}`}
            </span>
          </div>

          {cutoutLoading ? (
            <div className="empty-state compact">
              <Images size={35} />
              <h2>Đang tải danh sách ảnh tách nền...</h2>
            </div>
          ) : filteredCutoutItems.length > 0 ? (
            <div className="cutout-review-grid">
              {filteredCutoutItems.map((cItem) => (
                <article key={cItem.id} className="cutout-review-card">
                  <header style={{ display: "flex", flexDirection: "column", gap: 6, paddingBottom: 6, borderBottom: "1px solid #f1f5f9" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                      <strong style={{ fontSize: "0.95rem" }}>{cItem.fullName}</strong>
                      <span style={{ fontSize: "0.85rem", opacity: 0.7, fontFamily: "monospace" }}>{cItem.studentCode}</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                      <span
                        style={{
                          fontSize: "0.72rem",
                          padding: "2px 6px",
                          borderRadius: 4,
                          fontWeight: 600,
                          backgroundColor: cItem.photoEditPreference === "allow_edit" ? "#e0f2fe" : "#f1f5f9",
                          color: cItem.photoEditPreference === "allow_edit" ? "#0369a1" : "#475569",
                          border: `1px solid ${cItem.photoEditPreference === "allow_edit" ? "#bae6fd" : "#cbd5e1"}`,
                        }}
                      >
                        {cItem.photoEditPreference === "allow_edit" ? "✨ Cho phép sửa" : "📷 Giữ nguyên gốc"}
                      </span>
                      <button
                        type="button"
                        className="secondary-button compact-button"
                        style={{ fontSize: "0.72rem", padding: "2px 8px", height: "auto", display: "inline-flex", alignItems: "center", gap: 4 }}
                        disabled={queuingCode === cItem.studentCode}
                        onClick={() => void handleQueueSingleStudent(cItem.studentCode, cItem.fullName)}
                        title="Đẩy sinh viên này vào hàng đợi tạo ảnh lễ phục AI"
                      >
                        <Sparkles size={12} />
                        {queuingCode === cItem.studentCode ? "Đang gửi..." : "Gửi về hàng chờ"}
                      </button>
                    </div>
                  </header>
                  <div className="cutout-pair">
                    <figure>
                      <figcaption>{cItem.isOriginalChoice ? "Ảnh gốc SV (Dùng trên slide)" : "Ảnh lễ phục AI (Dùng trên slide)"}</figcaption>
                      <img
                        className="cutout-clickable-img"
                        src={cItem.originalUrl}
                        alt={`Ảnh của ${cItem.fullName}`}
                        loading="lazy"
                        onClick={() =>
                          setSelectedImageModal({
                            title: cItem.fullName,
                            subtitle: `MSSV: ${cItem.studentCode}`,
                            originalUrl: cItem.originalUrl,
                            sourceUrl: cItem.sourceUrl,
                            cutoutUrl: cItem.cutoutUrl,
                            generationId: cItem.generationId || undefined,
                            assetId: cItem.assetId || cItem.id,
                            initialMode: "original",
                          })
                        }
                      />
                    </figure>
                    <figure>
                      <figcaption>
                        {cItem.cutoutUrl
                          ? (cItem.isOriginalChoice ? "PNG tách nền ảnh gốc" : "PNG tách nền lễ phục AI")
                          : "Đang chờ tách nền"}
                      </figcaption>
                      {cItem.cutoutUrl ? (
                        <img
                          className="cutout-checker cutout-clickable-img"
                          src={cItem.cutoutUrl}
                          alt={`Ảnh tách nền ${cItem.fullName}`}
                          loading="lazy"
                          onClick={() =>
                            setSelectedImageModal({
                              title: cItem.fullName,
                              subtitle: `MSSV: ${cItem.studentCode}`,
                              originalUrl: cItem.originalUrl,
                              sourceUrl: cItem.sourceUrl,
                              cutoutUrl: cItem.cutoutUrl,
                              generationId: cItem.generationId || undefined,
                              assetId: cItem.assetId || cItem.id,
                              initialMode: "cutout",
                            })
                          }
                        />
                      ) : (
                        <div className="cutout-pending">Đang trong hàng đợi</div>
                      )}
                    </figure>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <Scissors size={40} />
              <h2>
                {search.trim()
                  ? "Không tìm thấy ảnh tách nền khớp từ khóa"
                  : "Chưa có ảnh tách nền nào"}
              </h2>
              <p>
                {search.trim()
                  ? `Không có ảnh tách nền nào khớp với "${search.trim()}".`
                  : "Hệ thống sẽ hiển thị ảnh đã tách nền khi tiến trình hoàn tất."}
              </p>
              {search.trim() && (
                <button className="secondary-button" onClick={() => setSearch("")}>
                  Xóa tìm kiếm
                </button>
              )}
            </div>
          )}

          {!showAllCutouts && (
            <nav className="cutout-pagination">
              <MaterialButton
                className="secondary-button"
                disabled={cutoutPage === 1 || cutoutLoading}
                onClick={() => setCutoutPage((value) => Math.max(1, value - 1))}
              >
                <ChevronLeft size={16} /> Trang trước
              </MaterialButton>
              <span>
                {cutoutPage} / {Math.max(1, Math.ceil(cutoutTotal / 24))}
              </span>
              <MaterialButton
                className="secondary-button"
                disabled={
                  cutoutPage >= Math.ceil(cutoutTotal / 24) || cutoutLoading
                }
                onClick={() => setCutoutPage((value) => value + 1)}
              >
                Trang sau <ChevronRight size={16} />
              </MaterialButton>
            </nav>
          )}
        </div>
      ) : viewMode === "gallery" || tier === "approved" ? (
        <div className="approved-gallery-container">
          <div className="approved-gallery-summary">
            <div className="approved-summary-left">
              <Images size={18} />
              <span>
                <strong>{displayItems.length.toLocaleString("vi-VN")}</strong>{" "}
                {tier === "approved"
                  ? "ảnh đã duyệt đạt chuẩn"
                  : tier === "quick"
                    ? "ảnh cần lọc nhanh"
                    : "ảnh cần soi kỹ"}
                {search.trim() && ` (lọc từ ${items.length.toLocaleString("vi-VN")} ảnh)`}
              </span>
            </div>

            {tier === "approved" && (
              <div className="approved-view-toggle">
                <button
                  type="button"
                  className={`approved-toggle-btn ${approvedViewType === "outfit" ? "active" : ""}`}
                  onClick={() => setApprovedViewType("outfit")}
                >
                  🎓 Ảnh lễ phục
                </button>
                <button
                  type="button"
                  className={`approved-toggle-btn ${approvedViewType === "cutout" ? "active" : ""}`}
                  onClick={() => setApprovedViewType("cutout")}
                >
                  ✂️ Tách nền PNG
                </button>
                <button
                  type="button"
                  className={`approved-toggle-btn ${approvedViewType === "original" ? "active" : ""}`}
                  onClick={() => setApprovedViewType("original")}
                >
                  📷 Ảnh gốc
                </button>
              </div>
            )}

            <div className="approved-summary-right">
              <MaterialButton
                className={`secondary-button compact-button ${showAllApproved ? "active" : ""}`}
                disabled={loading}
                onClick={() => setShowAllApproved((prev) => !prev)}
                title="Hiện toàn bộ danh sách 5 cột không phân trang"
              >
                <Maximize2 size={14} style={{ marginRight: 4 }} />
                {showAllApproved ? "Phân trang (25/trang)" : "Sổ hết ra (Xem tất cả)"}
              </MaterialButton>

              <MaterialButton
                className="secondary-button compact-button"
                disabled={loading}
                onClick={() => void load()}
              >
                <RotateCcw size={14} style={{ marginRight: 4 }} /> Làm mới
              </MaterialButton>

              <span className="approved-page-badge">
                {showAllApproved
                  ? `Tất cả (${displayItems.length})`
                  : `Trang ${approvedPage} / ${totalApprovedPages}`}
              </span>
            </div>
          </div>

          {loading ? (
            <div className="empty-state compact">
              <Images size={35} />
              <h2>Đang tải danh sách ảnh...</h2>
            </div>
          ) : displayItems.length > 0 ? (
            <div className="approved-gallery-grid">
              {pagedApprovedItems.map((gItem) => {
                const imgUrl =
                  tier === "approved"
                    ? (approvedViewType === "cutout"
                        ? gItem.cutoutOutput?.url || gItem.output?.url || ""
                        : approvedViewType === "original"
                          ? gItem.sourcePhoto?.url || gItem.output?.url || ""
                          : gItem.output?.url || gItem.sourcePhoto?.url || "")
                    : gItem.output?.url || gItem.sourcePhoto?.url || "";

                return (
                  <article key={gItem.id} className="approved-gallery-card">
                    <header>
                      <span className="approved-student-code">{gItem.student.studentCode}</span>
                      <span className="approved-class-name" title={gItem.student.className}>
                        {gItem.student.className}
                      </span>
                    </header>
                    <div
                      className={`approved-img-wrapper ${tier === "approved" && approvedViewType === "cutout" ? "cutout-checker" : ""}`}
                      onClick={() =>
                        setSelectedImageModal({
                          title: `${gItem.student.fullName} (${gItem.student.studentCode})`,
                          subtitle: gItem.student.className,
                          originalUrl: gItem.output?.url || gItem.sourcePhoto?.url || "",
                          sourceUrl: gItem.sourcePhoto?.url,
                          cutoutUrl: gItem.cutoutOutput?.url || gItem.output?.url,
                          generationId: gItem.id,
                          assetId: gItem.sourcePhoto?.id,
                          reviewId: gItem.id,
                          initialMode: tier === "approved" && approvedViewType === "cutout" ? "cutout" : "original",
                        })
                      }
                    >
                      <img
                        src={imgUrl}
                        alt={`Ảnh của ${gItem.student.fullName}`}
                        loading="lazy"
                        decoding="async"
                      />
                      <div className="approved-card-overlay">
                        <span className="overlay-zoom-hint">
                          <ZoomIn size={16} /> Soi chi tiết
                        </span>
                      </div>
                    </div>
                    <footer>
                      <div className="approved-card-info">
                        <strong title={gItem.student.fullName}>{gItem.student.fullName}</strong>
                        <span>{gItem.student.className}</span>
                      </div>
                      {tier === "approved" ? (
                        <button
                          type="button"
                          className="approved-reopen-btn"
                          title="Đưa lại hàng duyệt để xử lý lại"
                          disabled={busy || reopeningId === gItem.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleReopenItem(gItem.id);
                          }}
                        >
                          <RotateCcw size={13} /> {reopeningId === gItem.id ? "Đang chuyển..." : "Duyệt lại"}
                        </button>
                      ) : (
                        <div className="card-quick-actions">
                          <button
                            type="button"
                            className="card-action-btn approve"
                            disabled={busy}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleQuickCardDecide(gItem, "APPROVED");
                            }}
                            title="Duyệt đạt (A)"
                          >
                            <Check size={12} /> Duyệt
                          </button>
                          <button
                            type="button"
                            className="card-action-btn use-original"
                            disabled={busy}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleQuickCardDecide(gItem, "APPROVED", true);
                            }}
                            title="Dùng ảnh gốc (O)"
                          >
                            <UserRound size={12} /> Ảnh gốc
                          </button>
                          <button
                            type="button"
                            className="card-action-btn reject"
                            disabled={busy}
                            onClick={(e) => {
                              e.stopPropagation();
                              setRejectingItem(gItem);
                            }}
                            title="Loại ảnh & Tạo lại (R)"
                          >
                            <X size={12} /> Bỏ
                          </button>
                        </div>
                      )}
                    </footer>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="empty-state">
              <Images size={40} />
              <h2>
                {search.trim()
                  ? "Không tìm thấy ảnh khớp từ khóa"
                  : tier === "approved"
                    ? "Chưa có ảnh đã duyệt"
                    : tier === "quick"
                      ? "Đã xử lý hết ảnh cần lọc nhanh"
                      : "Không còn ảnh cần soi kỹ"}
              </h2>
              <p>
                {search.trim()
                  ? `Không có ảnh nào khớp "${search.trim()}". Thử mã SV, họ tên hoặc lớp khác.`
                  : tier === "approved"
                    ? "Chưa có ảnh nào được duyệt đạt chuẩn."
                    : "Hệ thống sẽ hiển thị thêm ảnh khi worker hoàn tất lô tiếp theo."}
              </p>
              {search.trim() && (
                <button className="secondary-button" onClick={() => setSearch("")}>
                  Xóa tìm kiếm
                </button>
              )}
            </div>
          )}

          {!showAllApproved && displayItems.length > approvedPageSize && (
            <nav className="cutout-pagination approved-pagination">
              <MaterialButton
                className="secondary-button"
                disabled={approvedPage === 1 || loading}
                onClick={() => setApprovedPage((value) => Math.max(1, value - 1))}
              >
                <ChevronLeft size={16} /> Trang trước
              </MaterialButton>
              <span>
                {approvedPage} / {totalApprovedPages}
              </span>
              <MaterialButton
                className="secondary-button"
                disabled={approvedPage >= totalApprovedPages || loading}
                onClick={() => setApprovedPage((value) => value + 1)}
              >
                Trang sau <ChevronRight size={16} />
              </MaterialButton>
            </nav>
          )}
        </div>
      ) : loading ? (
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
              {total > displayItems.length ? ` (trong ${total} ảnh chờ)` : ""}
            </span>
          </div>
          <div className="review-navigator" aria-label="Chuyển ảnh lễ phục đang duyệt">
            <span>Điều hướng hàng duyệt</span>
            <div>
              <MaterialButton
                type="button"
                variant="text"
                onClick={selectPrevious}
                disabled={current === 0}
              >
                <ChevronLeft size={16} /> Ảnh trước
              </MaterialButton>
              <strong>
                {current + 1} <small>/ {displayItems.length}</small>
              </strong>
              <MaterialButton
                type="button"
                variant="text"
                onClick={selectNext}
                disabled={current >= displayItems.length - 1}
              >
                Ảnh tiếp <ChevronRight size={16} />
              </MaterialButton>
            </div>
          </div>
          <ReviewViewer item={item} tier={tier === "quick" ? "quick" : "detailed"} />
          {kind === "banner" && (
            <ReviewAnalysisPanel
              analysis={analysis}
              analyzing={analyzing}
              busy={busy}
              error={analysisError}
              onAnalyze={() => void analyze()}
              onRetry={() => {
                if (analysis?.retryInstruction)
                  void decide("REJECTED", analysis.retryInstruction);
              }}
            />
          )}
          {rejecting ? (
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
                busy={busy || analyzing || uploading || cutoutBusy}
                cutoutBusy={cutoutBusy}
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
                onRetryCutout={
                  kind === "outfit" ? () => void retryCutout() : undefined
                }
                onOpenEditor={
                  kind === "outfit" && item
                    ? () =>
                        setEditorData({
                          title: `${item.student.fullName} (${item.student.studentCode})`,
                          subtitle: item.student.className,
                          originalUrl: item.output?.url || item.sourcePhoto?.url || "",
                          cutoutUrl: item.cutoutOutput?.url || item.output?.url,
                          generationId: item.id,
                          reviewId: item.id,
                        })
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
            title={kind === "outfit" ? "Chọn ảnh lễ phục cần duyệt" : "Chọn ảnh cần duyệt"}
          />
        </>
      ) : (
        <div className="empty-state">
          <Images size={40} />
          <h2>
            {tier === "quick"
              ? "Đã xử lý hết ảnh cần lọc nhanh"
              : "Không còn ảnh cần soi kỹ"}
          </h2>
          <p>Hệ thống sẽ hiển thị thêm ảnh khi worker hoàn tất lô tiếp theo.</p>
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

      <ImageModal
        data={selectedImageModal}
        onClose={() => setSelectedImageModal(null)}
        onOpenEditor={(data) => setEditorData(data)}
      />

      <ImageEditorModal
        isOpen={!!editorData}
        onClose={() => setEditorData(null)}
        title={editorData?.title || ""}
        subtitle={editorData?.subtitle}
        originalUrl={editorData?.originalUrl || ""}
        sourceUrl={editorData?.sourceUrl}
        cutoutUrl={editorData?.cutoutUrl}
        generationId={editorData?.generationId}
        assetId={editorData?.assetId}
        reviewId={editorData?.reviewId}
        onSaved={() => {
          void loadCutout();
          void load();
        }}
      />

      {rejectingItem && (
        <div className="image-modal-backdrop" onClick={() => setRejectingItem(null)}>
          <div
            className="image-modal-container"
            style={{
              maxWidth: 520,
              padding: 24,
              background: "#ffffff",
              borderRadius: 16,
              boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ marginBottom: 12 }}>
              <h3 style={{ margin: "0 0 4px 0", fontSize: 17, fontWeight: 700, color: "#0f172a" }}>
                Loại ảnh & Tạo lại
              </h3>
              <p style={{ margin: 0, fontSize: 13, color: "#64748b" }}>
                {rejectingItem.student.fullName} ({rejectingItem.student.studentCode} - {rejectingItem.student.className})
              </p>
            </div>
            <RejectPanel
              busy={busy}
              onCancel={() => setRejectingItem(null)}
              onConfirm={async (reason) => {
                await handleQuickCardDecide(rejectingItem, "REJECTED", false, reason);
                setRejectingItem(null);
              }}
            />
          </div>
        </div>
      )}
    </section>
  );
}
