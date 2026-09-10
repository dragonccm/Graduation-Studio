import { useEffect, useState } from "react";
import { ExternalLink, Scissors, X, ZoomIn } from "lucide-react";
import { MaterialButton } from "./MaterialButton";

export type ImageModalData = {
  title: string;
  subtitle?: string;
  originalUrl: string;
  sourceUrl?: string;
  cutoutUrl?: string | null;
  initialMode?: "original" | "cutout" | "both";
  generationId?: string;
  assetId?: string;
  reviewId?: string;
};

type ImageModalProps = {
  data: ImageModalData | null;
  onClose: () => void;
  onOpenEditor?: (data: ImageModalData) => void;
};

export function ImageModal({ data, onClose, onOpenEditor }: ImageModalProps) {
  const [activeTab, setActiveTab] = useState<"original" | "cutout" | "both">("both");
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    if (data) {
      if (data.initialMode) {
        setActiveTab(data.initialMode);
      } else if (data.cutoutUrl && data.originalUrl) {
        setActiveTab("both");
      } else if (data.cutoutUrl) {
        setActiveTab("cutout");
      } else {
        setActiveTab("original");
      }
      setZoomed(false);
    }
  }, [data]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    if (data) {
      window.addEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "hidden";
    }
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "";
    };
  }, [data, onClose]);

  if (!data) return null;

  const currentUrl =
    activeTab === "cutout" && data.cutoutUrl ? data.cutoutUrl : data.originalUrl;

  return (
    <div className="image-modal-backdrop" onClick={onClose}>
      <div className="image-modal-container" onClick={(e) => e.stopPropagation()}>
        <header className="image-modal-header">
          <div className="image-modal-title">
            <h3>{data.title}</h3>
            {data.subtitle && <span>{data.subtitle}</span>}
          </div>

          <div className="image-modal-controls">
            {data.cutoutUrl && data.originalUrl && (
              <div className="image-modal-tabs">
                <button
                  type="button"
                  className={activeTab === "both" ? "active" : ""}
                  onClick={() => setActiveTab("both")}
                >
                  Xem song song
                </button>
                <button
                  type="button"
                  className={activeTab === "original" ? "active" : ""}
                  onClick={() => setActiveTab("original")}
                >
                  Ảnh gốc
                </button>
                <button
                  type="button"
                  className={activeTab === "cutout" ? "active" : ""}
                  onClick={() => setActiveTab("cutout")}
                >
                  PNG Tách nền
                </button>
              </div>
            )}

            {onOpenEditor && (
              <MaterialButton
                variant="filled"
                className="compact-button"
                onClick={() => {
                  onClose();
                  onOpenEditor(data);
                }}
                style={{ background: "#3b82f6", color: "#fff" }}
                title="Cắt ảnh & Tách nền lại"
              >
                <Scissors size={14} style={{ marginRight: 4 }} /> Tool Cắt & Tách Nền
              </MaterialButton>
            )}

            <MaterialButton
              variant="text"
              className="compact-button"
              onClick={() => setZoomed(!zoomed)}
              title="Phóng to / Thu nhỏ"
            >
              <ZoomIn size={16} /> {zoomed ? "Thu nhỏ" : "Phóng to"}
            </MaterialButton>

            <a
              href={currentUrl}
              target="_blank"
              rel="noreferrer"
              className="secondary-button compact-button"
              title="Mở ảnh gốc trong tab mới"
            >
              <ExternalLink size={14} /> Mở tab mới
            </a>

            <button type="button" className="image-modal-close" onClick={onClose}>
              <X size={20} />
            </button>
          </div>
        </header>

        <main className="image-modal-body">
          {activeTab === "both" && data.cutoutUrl && data.originalUrl ? (
            <div className="image-modal-both-grid">
              <figure className="image-modal-figure">
                <figcaption>Ảnh gốc</figcaption>
                <div className={`image-modal-img-wrap ${zoomed ? "zoomed" : ""}`}>
                  <img src={data.originalUrl} alt={`Ảnh gốc ${data.title}`} />
                </div>
              </figure>

              <figure className="image-modal-figure">
                <figcaption>PNG đã tách nền</figcaption>
                <div className={`image-modal-img-wrap cutout-checker ${zoomed ? "zoomed" : ""}`}>
                  <img src={data.cutoutUrl} alt={`PNG tách nền ${data.title}`} />
                </div>
              </figure>
            </div>
          ) : (
            <figure className="image-modal-figure single">
              <figcaption>
                {activeTab === "cutout" ? "PNG đã tách nền" : "Ảnh gốc"}
              </figcaption>
              <div
                className={`image-modal-img-wrap ${activeTab === "cutout" ? "cutout-checker" : ""} ${
                  zoomed ? "zoomed" : ""
                }`}
              >
                <img src={currentUrl} alt={data.title} />
              </div>
            </figure>
          )}
        </main>
      </div>
    </div>
  );
}
