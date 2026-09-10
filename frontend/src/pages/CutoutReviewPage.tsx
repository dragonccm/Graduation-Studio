import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  Grid,
  ImageOff,
  Layers,
  RefreshCw,
  Scissors,
  Sliders,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";
import { PageHeader } from "../components/PageHeader";
import { MaterialButton } from "../components/MaterialButton";
import { ImageEditorModal } from "../components/ImageEditorModal";
import { useWorkflow } from "../features/workflow/WorkflowProvider";
import { api, type ReviewItem } from "../services/apiClient";

type CutoutItem = {
  id: string;
  studentCode: string;
  fullName: string;
  className?: string;
  originalUrl: string;
  cutoutUrl: string | null;
  isGenerationJob?: boolean;
  generationId?: string;
};

type EvaluationResult = {
  score: number;
  verdict: "PASS" | "NEEDS_TUNING" | "FAIL";
  issues: string[];
  backgroundLeakage: boolean;
  edgeHalo: boolean;
  detailPreservation: {
    cap: boolean;
    tassel: boolean;
    hair: boolean;
    shoulders: boolean;
  };
  suggestedParams: {
    threshold: number;
    cleanArea: number;
    trimShadow: boolean;
    model: string;
  };
  summary: string;
};

export function CutoutReviewPage() {
  const { campaign } = useWorkflow();
  const [items, setItems] = useState<CutoutItem[]>([]);
  const [total, setTotal] = useState(0);
  const [current, setCurrent] = useState(0);
  const [viewMode, setViewMode] = useState<"workspace" | "grid">("workspace");
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);

  // Qwen AI Evaluation state
  const [evaluating, setEvaluating] = useState(false);
  const [evaluation, setEvaluation] = useState<EvaluationResult | null>(null);
  const [evalError, setEvalError] = useState("");

  // Custom Tuning state
  const [customParams, setCustomParams] = useState<{
    threshold: number;
    cleanArea: number;
    trimShadow: boolean;
    model: string;
  }>({
    threshold: 20,
    cleanArea: 0.03,
    trimShadow: true,
    model: "isnet-general-use",
  });

  const loadData = useCallback(async () => {
    if (!campaign?.id) return;
    setLoading(true);
    try {
      // 1. Tải danh sách ảnh từ cả 2 nguồn (ảnh AI đã ghép và ảnh gốc đã nộp)
      const [reviewResult, sourceResult] = await Promise.all([
        api.listReviews(campaign.id, "quick", "outfit").catch(() => ({ items: [], total: 0 })),
        api.sourceCutoutReview(campaign.id, 1, 100).catch(() => ({ items: [], total: 0 })),
      ]);

      const combined: CutoutItem[] = [];
      const seenCodes = new Set<string>();

      // Lấy từ outfit generations có cutout
      for (const rev of reviewResult.items) {
        if (rev.output?.url) {
          seenCodes.add(rev.student.studentCode);
          combined.push({
            id: rev.id,
            studentCode: rev.student.studentCode,
            fullName: rev.student.fullName,
            className: rev.student.className ?? undefined,
            originalUrl: rev.output.url,
            cutoutUrl: rev.cutoutOutput?.url ?? null,
            isGenerationJob: true,
            generationId: rev.id,
          });
        }
      }

      // Lấy từ source assets cho các sinh viên không có outfit generation
      for (const src of sourceResult.items) {
        if (!seenCodes.has(src.studentCode)) {
          combined.push({
            id: src.id,
            studentCode: src.studentCode,
            fullName: src.fullName,
            originalUrl: src.originalUrl,
            cutoutUrl: src.cutoutUrl,
            isGenerationJob: false,
          });
        }
      }

      setItems(combined);
      setTotal(combined.length);
      setCurrent(0);
    } catch {
      // Không chặn luồng
    } finally {
      setLoading(false);
    }
  }, [campaign?.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const currentItem = items[current];

  // Reset evaluation when item changes
  useEffect(() => {
    setEvaluation(null);
    setEvalError("");
  }, [currentItem?.id]);

  const handleEvaluateAI = async () => {
    if (!currentItem || !currentItem.cutoutUrl) {
      setEvalError("Cần có cả ảnh trước cắt và ảnh PNG tách nền để đánh giá.");
      return;
    }
    setEvaluating(true);
    setEvalError("");
    try {
      let res: EvaluationResult;
      if (currentItem.isGenerationJob && currentItem.generationId) {
        res = await api.evaluateCutout(currentItem.generationId);
      } else {
        res = await api.evaluateSourceCutout(currentItem.id);
      }
      setEvaluation(res);
      if (res.suggestedParams) {
        setCustomParams(res.suggestedParams);
      }
    } catch (err: any) {
      setEvalError(err?.message || "Đánh giá AI thất bại.");
    } finally {
      setEvaluating(false);
    }
  };

  const handleRetryCutout = async (useSuggested = false) => {
    if (!currentItem) return;
    setActionBusy(true);
    setNotice("Đang gửi yêu cầu tách nền lại...");
    try {
      const options = useSuggested && evaluation?.suggestedParams ? evaluation.suggestedParams : undefined;
      if (currentItem.isGenerationJob && currentItem.generationId) {
        if (options) {
          await api.retryCutoutCustom(currentItem.generationId, options);
        } else {
          await api.retryCutout(currentItem.generationId);
        }
      } else {
        await api.retrySourceCutout(currentItem.id, options);
      }
      setNotice("Đã xếp hàng tách nền lại thành công! Đang cập nhật...");
      setTimeout(() => {
        void loadData();
        setNotice("");
      }, 3000);
    } catch (err: any) {
      setNotice(`Lỗi: ${err?.message || "Không thể chạy lại tách nền"}`);
    } finally {
      setActionBusy(false);
    }
  };

  const handleApprove = () => {
    setNotice("Đã ghi nhận ảnh tách nền đạt chuẩn!");
    if (current < items.length - 1) {
      setCurrent((c) => c + 1);
    }
    setTimeout(() => setNotice(""), 2000);
  };

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "a" || e.key === "A") {
        e.preventDefault();
        handleApprove();
      } else if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        void handleRetryCutout(false);
      } else if (e.key === "e" || e.key === "E") {
        e.preventDefault();
        void handleEvaluateAI();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setCurrent((c) => Math.max(0, c - 1));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setCurrent((c) => Math.min(items.length - 1, c + 1));
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [current, items.length, currentItem, evaluation]);

  if (!campaign?.id) {
    return (
      <section className="page-surface">
        <PageHeader
          eyebrow="KIỂM TRA CHẤT LƯỢNG TÁCH NỀN"
          title="Chưa mở đợt làm việc"
          description="Hãy chọn hoặc tạo một đợt tốt nghiệp trước khi duyệt ảnh tách nền."
        />
      </section>
    );
  }

  return (
    <section className="page-surface cutout-review-workspace">
      <PageHeader
        eyebrow="BƯỚC 2 · KIỂM DUYỆT TÁCH NỀN"
        title="Duyệt ảnh tách nền (PNG trong suốt)"
        description="So sánh ảnh trước và sau khi tách nền. Sử dụng AI Qwen3.8-27B để soi viền, phát hiện dính nền / lem tóc / mất mũ và tự động điều chỉnh thông số tách lại chuẩn xác."
        aside={
          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <MaterialButton
              variant="text"
              className={viewMode === "workspace" ? "is-active" : ""}
              onClick={() => setViewMode("workspace")}
            >
              <Layers size={16} /> Soi chi tiết
            </MaterialButton>
            <MaterialButton
              variant="text"
              className={viewMode === "grid" ? "is-active" : ""}
              onClick={() => setViewMode("grid")}
            >
              <Grid size={16} /> Xem dạng lưới
            </MaterialButton>
            <MaterialButton
              className="secondary-button"
              disabled={loading}
              onClick={() => void loadData()}
            >
              <RefreshCw size={16} /> Làm mới
            </MaterialButton>
          </div>
        }
      />

      {notice && (
        <div className="review-notice-banner" role="status" style={{ margin: "10px 0" }}>
          <Sparkles size={16} />
          <span>{notice}</span>
        </div>
      )}

      {viewMode === "workspace" && currentItem ? (
        <div className="cutout-workspace-layout">
          {/* Main Stage */}
          <div className="cutout-stage-container">
            <div className="cutout-header-info">
              <div className="student-badge">
                <strong>{currentItem.fullName}</strong>
                <span>Mã SV: {currentItem.studentCode}</span>
                {currentItem.className && <span className="pill">{currentItem.className}</span>}
              </div>
              <div className="counter-pill">
                Ảnh {current + 1} / {items.length}
              </div>
            </div>

            <div className="cutout-comparison-view">
              {/* Left: Original / Uncut */}
              <figure className="cutout-figure">
                <figcaption>Ảnh trước khi cắt (Ảnh gốc / AI)</figcaption>
                <div className="cutout-image-wrapper">
                  <img src={currentItem.originalUrl} alt="Ảnh trước khi cắt" />
                  <a
                    href={currentItem.originalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="open-full-btn"
                  >
                    <ExternalLink size={13} /> Xem ảnh gốc
                  </a>
                </div>
              </figure>

              {/* Right: Transparent Cutout PNG */}
              <figure className="cutout-figure primary">
                <figcaption>Ảnh PNG đã tách nền (Nền trong suốt)</figcaption>
                <div className="cutout-image-wrapper cutout-checkerboard">
                  {currentItem.cutoutUrl ? (
                    <>
                      <img src={currentItem.cutoutUrl} alt="PNG đã tách nền" />
                      <a
                        href={currentItem.cutoutUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="open-full-btn"
                      >
                        <ExternalLink size={13} /> Mở file PNG
                      </a>
                    </>
                  ) : (
                    <div className="image-missing">
                      <ImageOff size={28} />
                      <span>Chưa có file PNG tách nền</span>
                      <small>Bấm "Tách lại" bên dưới để đưa vào hàng đợi</small>
                    </div>
                  )}
                </div>
              </figure>
            </div>

            {/* Action Toolbar */}
            <div className="cutout-actions-bar">
              <MaterialButton
                variant="filled"
                className="review-button approve"
                disabled={actionBusy}
                onClick={handleApprove}
              >
                <Check size={18} />
                <span>
                  Chấp nhận <kbd>A</kbd>
                </span>
              </MaterialButton>

              <div className="review-action-tools">
                <MaterialButton
                  variant="text"
                  className="review-button retry-cutout"
                  disabled={actionBusy}
                  onClick={() => void handleRetryCutout(false)}
                >
                  <Scissors size={17} />
                  <span>
                    Tách lại <kbd>R</kbd>
                  </span>
                </MaterialButton>

                <MaterialButton
                  variant="text"
                  className="review-button ai-eval"
                  disabled={evaluating || !currentItem.cutoutUrl}
                  onClick={() => void handleEvaluateAI()}
                  style={{ color: "#1a73e8", fontWeight: 600 }}
                >
                  <Bot size={17} />
                  <span>{evaluating ? "Qwen đang soi viền…" : "Đánh giá AI Qwen3.8-27B"} <kbd>E</kbd></span>
                </MaterialButton>

                <MaterialButton
                  variant="outlined"
                  disabled={actionBusy || !currentItem}
                  onClick={() => setEditorOpen(true)}
                >
                  <Scissors size={16} style={{ marginRight: 6 }} />
                  <span>Tool Cắt & Tách Nền</span>
                </MaterialButton>

                {currentItem && evaluation?.suggestedParams && (
                  <MaterialButton
                    variant="filled"
                    disabled={actionBusy}
                    onClick={() => void handleRetryCutout(true)}
                    style={{ background: "#1a73e8", color: "#fff" }}
                  >
                    <Sparkles size={16} />
                    <span>Tách lại với AI tối ưu</span>
                  </MaterialButton>
                )}
              </div>
            </div>
          </div>

          {/* Right Side: Qwen AI Evaluation & Tuning Drawer */}
          <aside className="cutout-ai-panel">
            <header className="ai-panel-header">
              <Bot size={18} />
              <strong>Chuyên gia AI Qwen3.8-27B VLM</strong>
            </header>

            {evaluating && (
              <div className="ai-panel-loading">
                <Sparkles className="spin" size={24} />
                <span>Mô hình thị giác đang phân tích viền tóc, mép mũ, tua rua và độ sạch nền...</span>
              </div>
            )}

            {evalError && (
              <div className="ai-panel-error">
                <AlertTriangle size={16} />
                <span>{evalError}</span>
              </div>
            )}

            {evaluation && !evaluating && (
              <div className="ai-evaluation-content">
                {/* Score badge */}
                <div className={`score-card ${evaluation.verdict.toLowerCase()}`}>
                  <div className="score-number">{evaluation.score}<span>/100</span></div>
                  <div className="score-verdict">
                    {evaluation.verdict === "PASS" && <CheckCircle2 size={16} />}
                    {evaluation.verdict !== "PASS" && <AlertTriangle size={16} />}
                    <strong>
                      {evaluation.verdict === "PASS"
                        ? "ĐẠT CHUẨN XUẤT SẮC"
                        : evaluation.verdict === "NEEDS_TUNING"
                        ? "CẦN TINH CHỈNH VIỀN"
                        : "CHƯA ĐẠT CHUẨN"}
                    </strong>
                  </div>
                </div>

                <p className="ai-summary">{evaluation.summary}</p>

                {/* Details Check */}
                <div className="ai-criteria-list">
                  <div className={`criterion-item ${evaluation.detailPreservation.cap ? "good" : "bad"}`}>
                    {evaluation.detailPreservation.cap ? <Check size={14} /> : <X size={14} />}
                    <span>Mép mũ cử nhân</span>
                  </div>
                  <div className={`criterion-item ${evaluation.detailPreservation.tassel ? "good" : "bad"}`}>
                    {evaluation.detailPreservation.tassel ? <Check size={14} /> : <X size={14} />}
                    <span>Tua rua nón</span>
                  </div>
                  <div className={`criterion-item ${evaluation.detailPreservation.hair ? "good" : "bad"}`}>
                    {evaluation.detailPreservation.hair ? <Check size={14} /> : <X size={14} />}
                    <span>Sợi tóc & Cổ áo</span>
                  </div>
                  <div className={`criterion-item ${!evaluation.backgroundLeakage ? "good" : "bad"}`}>
                    {!evaluation.backgroundLeakage ? <Check size={14} /> : <X size={14} />}
                    <span>Không dính nền cũ</span>
                  </div>
                </div>

                {evaluation.issues.length > 0 && (
                  <div className="ai-issues-box">
                    <strong>Điểm cần lưu ý:</strong>
                    <ul>
                      {evaluation.issues.map((iss, i) => (
                        <li key={i}>{iss}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Suggested Tuning */}
                <div className="suggested-tuning-box">
                  <div className="tuning-header">
                    <Sliders size={15} />
                    <strong>Thông số đề xuất cho lần tách tới:</strong>
                  </div>
                  <div className="tuning-grid">
                    <div>Ngưỡng Alpha (Threshold): <strong>{evaluation.suggestedParams.threshold}</strong></div>
                    <div>Lọc nhiễu (Clean Area): <strong>{evaluation.suggestedParams.cleanArea}</strong></div>
                    <div>Cắt bóng đáy (Trim Shadow): <strong>{evaluation.suggestedParams.trimShadow ? "Bật" : "Tắt"}</strong></div>
                    <div>Model: <strong>{evaluation.suggestedParams.model}</strong></div>
                  </div>
                  <MaterialButton
                    variant="filled"
                    className="apply-tuning-btn"
                    disabled={actionBusy}
                    onClick={() => void handleRetryCutout(true)}
                  >
                    <Sparkles size={15} /> Áp dụng thông số & Tách lại ngay
                  </MaterialButton>
                </div>
              </div>
            )}

            {!evaluation && !evaluating && (
              <div className="ai-panel-placeholder">
                <Bot size={36} />
                <p>Bấm nút <strong>"Đánh giá AI Qwen3.8-27B"</strong> để mô hình VLM tự động kiểm tra độ sắc nét của viền, phát hiện khuyết điểm và đưa ra bộ thông số tối ưu nhất.</p>
                <MaterialButton
                  variant="outlined"
                  disabled={!currentItem.cutoutUrl}
                  onClick={() => void handleEvaluateAI()}
                >
                  Bắt đầu đánh giá ngay
                </MaterialButton>
              </div>
            )}
          </aside>
        </div>
      ) : null}

      {/* Grid Mode */}
      {viewMode === "grid" && (
        <div className="cutout-review-grid" style={{ marginTop: "16px" }}>
          {items.map((item, index) => (
            <article
              key={item.id}
              className={`cutout-review-card ${index === current ? "is-selected" : ""}`}
              onClick={() => {
                setCurrent(index);
                setViewMode("workspace");
              }}
              style={{ cursor: "pointer" }}
            >
              <header>
                <strong>{item.fullName}</strong>
                <span>{item.studentCode}</span>
              </header>
              <div className="cutout-pair">
                <figure>
                  <figcaption>Ảnh trước cắt</figcaption>
                  <img src={item.originalUrl} alt={item.fullName} loading="lazy" />
                </figure>
                <figure>
                  <figcaption>{item.cutoutUrl ? "PNG tách nền" : "Chưa tách"}</figcaption>
                  {item.cutoutUrl ? (
                    <img className="cutout-checker" src={item.cutoutUrl} alt={item.fullName} loading="lazy" />
                  ) : (
                    <div className="cutout-pending">Chờ tách nền</div>
                  )}
                </figure>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Bottom Queue Strip */}
      {items.length > 0 && (
        <section className="review-queue" style={{ marginTop: "16px" }}>
          <header className="review-queue-header">
            <div>
              <strong>Danh sách ảnh tách nền ({items.length} ảnh)</strong>
            </div>
            <div className="review-queue-pager">
              <MaterialButton
                type="button"
                variant="text"
                disabled={current === 0}
                onClick={() => setCurrent((c) => Math.max(0, c - 1))}
              >
                <ChevronLeft size={16} /> Trước
              </MaterialButton>
              <strong>
                {current + 1} / {items.length}
              </strong>
              <MaterialButton
                type="button"
                variant="text"
                disabled={current === items.length - 1}
                onClick={() => setCurrent((c) => Math.min(items.length - 1, c + 1))}
              >
                Tiếp <ChevronRight size={16} />
              </MaterialButton>
            </div>
          </header>
          <div className="review-queue-grid">
            {items.map((it, idx) => (
              <MaterialButton
                key={it.id}
                className={idx === current ? "active" : ""}
                variant="text"
                onClick={() => setCurrent(idx)}
              >
                <img src={it.cutoutUrl || it.originalUrl} alt="" loading="lazy" />
                <span>{it.studentCode}</span>
              </MaterialButton>
            ))}
          </div>
        </section>
      )}

      {currentItem && (
        <ImageEditorModal
          isOpen={editorOpen}
          onClose={() => setEditorOpen(false)}
          title={`${currentItem.fullName} (${currentItem.studentCode})`}
          subtitle={currentItem.className}
          originalUrl={currentItem.originalUrl}
          cutoutUrl={currentItem.cutoutUrl}
          generationId={currentItem.isGenerationJob ? currentItem.generationId || currentItem.id : undefined}
          assetId={!currentItem.isGenerationJob ? currentItem.id : undefined}
          onSaved={() => {
            void loadData();
          }}
        />
      )}
    </section>
  );
}
