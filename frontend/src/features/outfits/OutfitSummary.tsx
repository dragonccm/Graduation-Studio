import { AlertCircle, CheckCircle2, ImageOff, Sparkles } from "lucide-react";
import type { OutfitOverview } from "../../services/apiClient";

export function OutfitSummary({ overview }: { overview: OutfitOverview }) {
  const count = (value: number) => value.toLocaleString("vi-VN");
  return (
    <div className="summary-grid">
      <div className="summary-card success">
        <CheckCircle2 size={22} />
        <span>Đủ hai ảnh</span>
        <strong>{count(overview.ready)}</strong>
        <small>Vào thẳng bước tạo banner</small>
      </div>
      <div className="summary-card">
        <Sparkles size={22} />
        <span>Sẽ ghép áo</span>
        <strong>{count(overview.needs_synthesis)}</strong>
        <small>{count(overview.plannedJobs)} ảnh cần tạo</small>
      </div>
      <div className="summary-card">
        <AlertCircle size={22} />
        <span>Chờ gán nhãn</span>
        <strong>{count(overview.needs_label)}</strong>
        <small>{count(overview.unlabelledPhotos)} ảnh chưa rõ loại áo</small>
      </div>
      <div className="summary-card danger">
        <ImageOff size={22} />
        <span>Chưa có ảnh</span>
        <strong>{count(overview.no_photo)}</strong>
        <small>Cần sinh viên nộp ảnh</small>
      </div>
    </div>
  );
}
