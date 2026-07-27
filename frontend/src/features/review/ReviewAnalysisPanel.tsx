import { AlertTriangle, CheckCircle2, LoaderCircle, RefreshCw, Sparkles } from "lucide-react";
import type { ReviewComparison } from "../../services/apiClient";

const CATEGORY_LABEL: Record<string, string> = {
  LAYOUT: "Bố cục",
  STYLE: "Phong cách",
  POSE: "Tư thế",
  FACE_IDENTITY: "Khuôn mặt",
  BODY_BUILD: "Vóc dáng",
  WARDROBE: "Trang phục",
  PROP: "Đạo cụ",
  BACKGROUND: "Nền",
};

const SEVERITY_LABEL: Record<string, string> = {
  CRITICAL: "Cần sửa ngay",
  MAJOR: "Cần sửa",
  MINOR: "Có thể chỉnh",
};

export function ReviewAnalysisPanel({
  analysis,
  analyzing,
  busy,
  error,
  onAnalyze,
  onRetry,
}: {
  analysis: ReviewComparison | null;
  analyzing: boolean;
  busy: boolean;
  error: string;
  onAnalyze: () => void;
  onRetry: () => void;
}) {
  const canRetry =
    analysis?.available &&
    analysis.verdict === "NEEDS_REPAIR" &&
    Boolean(analysis.retryInstruction);

  return (
    <section className="review-analysis" aria-live="polite">
      <div className="review-analysis-heading">
        <div>
          <span>KIỂM TRA BẰNG AI</span>
          <strong>So sánh kết quả với ảnh mẫu và ảnh gốc</strong>
          <p>
            Đối chiếu bố cục/phong cách với banner mẫu, rồi đối chiếu khuôn mặt và vóc dáng với ảnh sinh viên.
          </p>
        </div>
        <button
          type="button"
          className="analyze-button"
          disabled={analyzing || busy}
          onClick={onAnalyze}
        >
          {analyzing ? <LoaderCircle className="spin" size={17} /> : <Sparkles size={17} />}
          {analyzing ? "Đang phân tích 3 ảnh..." : analysis ? "Phân tích lại" : "Phân tích ảnh"}
        </button>
      </div>

      {analyzing && (
        <div className="analysis-loading">
          <LoaderCircle className="spin" size={18} />
          AI đang so khớp bố cục, phong cách, khuôn mặt và vóc dáng. Vui lòng chờ.
        </div>
      )}
      {error && <div className="analysis-error">{error}</div>}
      {analysis && !analyzing && (
        <div className="analysis-result">
          <div className="analysis-summary">
            <div className={`analysis-score ${analysis.verdict.toLowerCase()}`}>
              {analysis.verdict === "PASS" ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
              <strong>{analysis.score}/100</strong>
            </div>
            <div>
              <strong>
                {analysis.verdict === "PASS"
                  ? "Đạt đối chiếu"
                  : analysis.verdict === "NEEDS_REPAIR"
                    ? "Có điểm cần sửa"
                    : "Chưa đủ dữ liệu để kết luận"}
              </strong>
              <p>{analysis.summary}</p>
            </div>
          </div>
          {analysis.reason && <p className="analysis-unavailable">{analysis.reason}</p>}
          {analysis.issues.length > 0 && (
            <ol className="analysis-issues">
              {analysis.issues.map((issue, index) => (
                <li key={`${issue.category}-${index}`}>
                  <div>
                    <span className={`severity ${issue.severity.toLowerCase()}`}>
                      {SEVERITY_LABEL[issue.severity]}
                    </span>
                    <strong>{CATEGORY_LABEL[issue.category]}</strong>
                    <p>{issue.observation}</p>
                  </div>
                  <span className="repair-note">Sửa: {issue.repairInstruction}</span>
                </li>
              ))}
            </ol>
          )}
          {canRetry && (
            <button className="analysis-retry" type="button" disabled={busy} onClick={onRetry}>
              <RefreshCw size={16} />
              {busy ? "Đang xếp tạo lại..." : "Tạo lại theo báo cáo này"}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
