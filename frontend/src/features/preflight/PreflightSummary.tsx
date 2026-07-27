import { AlertCircle, CheckCircle2 } from "lucide-react";

export function PreflightSummary({
  total,
  valid,
}: {
  total: number;
  valid: number;
}) {
  const errors = total - valid;
  return (
    <div className="summary-grid">
      <div className="summary-card success">
        <CheckCircle2 size={22} />
        <span>Đủ điều kiện</span>
        <strong>{valid.toLocaleString("vi-VN")}</strong>
        <small>Có ảnh gốc, sẵn sàng tạo banner</small>
      </div>
      <div className="summary-card danger">
        <AlertCircle size={22} />
        <span>Thiếu ảnh gốc</span>
        <strong>{errors.toLocaleString("vi-VN")}</strong>
        <small>Cần tải ảnh trước khi chia lô</small>
      </div>
      <div className="summary-card">
        <span>Tỷ lệ dữ liệu hợp lệ</span>
        <strong>{total ? Math.round((valid / total) * 100) : 0}%</strong>
        <small>Trên toàn bộ danh sách</small>
      </div>
    </div>
  );
}
