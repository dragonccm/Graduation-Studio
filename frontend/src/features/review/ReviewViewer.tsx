import { useEffect, useMemo, useState } from "react";
import { ExternalLink, ImageOff, TriangleAlert } from "lucide-react";
import type { ReviewAsset, ReviewItem } from "../../services/apiClient";

const LAYOUT_ISSUE_LABELS: Record<string, string> = {
  FRONT_SUBJECT_NOT_DOMINANT: "Nhân vật áo blouse phía trước chưa đủ nổi bật",
  REAR_SUBJECT_TOO_LARGE: "Nhân vật cử nhân phía sau đang quá lớn",
  LEFT_RIGHT_OR_LAYERING_WRONG: "Vị trí trái/phải hoặc lớp trước/sau chưa đúng",
  FRONT_ARMS_NOT_CROSSED: "Tư thế khoanh tay của nhân vật phía trước chưa đúng",
  REAR_DIPLOMA_POSE_WRONG: "Tư thế giơ bằng của nhân vật phía sau chưa đúng",
};

function ImagePanel({
  asset,
  label,
  primary = false,
  checkerboard = false,
}: {
  asset?: ReviewAsset | null;
  label: string;
  primary?: boolean;
  checkerboard?: boolean;
}) {
  return (
    <figure className={`review-image ${primary ? "primary" : ""}`}>
      <figcaption>{label}</figcaption>
      {asset ? (
        <a
          href={asset.url}
          target="_blank"
          rel="noreferrer"
          className={checkerboard ? "cutout-checkerboard" : undefined}
        >
          <img
            src={asset.url}
            alt={label}
            loading={primary ? "eager" : "lazy"}
          />
          <span>
            <ExternalLink size={14} /> Mở ảnh gốc
          </span>
        </a>
      ) : (
        <div className="image-missing">
          <ImageOff size={24} /> Không có ảnh
        </div>
      )}
    </figure>
  );
}

export function ReviewViewer({
  item,
  tier,
}: {
  item: ReviewItem;
  tier: "quick" | "detailed";
}) {
  const isBanner = item.slot === "BANNER";
  const hasCutout = !!item.cutoutOutput;
  const [view, setView] = useState<"generated" | "cutout">("generated");
  useEffect(() => {
    setView("generated");
  }, [item.id]);
  const activeView = useMemo(() => {
    if (view === "cutout" && item.cutoutOutput) return "cutout";
    return "generated";
  }, [item.cutoutOutput, view]);
  const primaryAsset =
    activeView === "cutout" ? item.cutoutOutput : item.output;
  const layout = item.autoCheckResult?.layout;
  const layoutIssues = layout?.issues
    .map((issue) => LAYOUT_ISSUE_LABELS[issue] ?? issue)
    .join(" · ");
  return (
    <div className={`review-viewer ${tier}`}>
      <div className="review-primary-stage">
        {!isBanner && hasCutout && (
          <div className="review-view-toggle" role="tablist" aria-label="Chế độ xem ảnh">
            <button
              type="button"
              role="tab"
              aria-selected={activeView === "generated"}
              className={activeView === "generated" ? "is-active" : ""}
              onClick={() => setView("generated")}
            >
              Ảnh AI
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeView === "cutout"}
              className={activeView === "cutout" ? "is-active" : ""}
              onClick={() => setView("cutout")}
            >
              Cắt nền
            </button>
          </div>
        )}
        <ImagePanel
          asset={primaryAsset}
          label={
            isBanner
              ? "Banner cuối cần duyệt"
              : activeView === "cutout"
                ? "Ảnh đã cắt nền"
                : "Ảnh AI cần duyệt"
          }
          primary
          checkerboard={!isBanner && activeView === "cutout"}
        />
        {!isBanner && !hasCutout && (
          <p className="review-cutout-hint">
            Chưa có bản cắt nền — bấm <strong>Tách lại</strong> bên dưới hoặc đợi worker xử lý.
          </p>
        )}
      </div>
      <aside className={`source-images ${isBanner ? "direct-banner" : ""}`}>
        <header className="source-images-header">
          <span>Đối chiếu nguồn</span>
          <small>Mở ảnh để xem chi tiết</small>
        </header>
        {tier === "detailed" && layout && layout.verdict !== "PASS" && (
          <div className="layout-review-notice" role="status">
            <TriangleAlert size={15} />
            <div>
              <strong>Hệ thống cần kiểm tra lại bố cục</strong>
              <span>
                {layoutIssues || "Không thể xác định chắc chắn từ lần quét tự động."}
                {layout.confidence > 0
                  ? ` (${Math.round(layout.confidence * 100)}% tin cậy)`
                  : ""}
              </span>
            </div>
          </div>
        )}
        <div className="source-images-grid">
          {isBanner ? (
            <>
              <ImagePanel asset={item.sourcePhoto} label="Ảnh gốc sinh viên" />
              <ImagePanel
                asset={item.references?.diploma}
                label="Mẫu bằng tốt nghiệp"
              />
              <ImagePanel
                asset={item.references?.graduation}
                label="Mẫu lễ phục chuẩn"
              />
              <ImagePanel asset={item.template} label="Mẫu banner" />
            </>
          ) : (
            <>
              <ImagePanel asset={item.sourcePhoto} label="Ảnh gốc sinh viên" />
              <ImagePanel asset={item.template} label="Ảnh mẫu" />
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
