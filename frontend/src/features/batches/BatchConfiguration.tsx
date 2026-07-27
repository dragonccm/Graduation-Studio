import { Clock3, ServerCog, ShieldCheck } from "lucide-react";

export function BatchConfiguration() {
  return (
    <div className="operation-grid">
      <div>
        <ServerCog size={21} />
        <span>Số tác vụ chạy cùng lúc</span>
        <strong>1</strong>
        <small>Tạo tuần tự để tránh bị chặn API</small>
      </div>
      <div>
        <Clock3 size={21} />
        <span>Khoảng nghỉ giữa hai yêu cầu</span>
        <strong>1 giây</strong>
        <small>Giảm lỗi giới hạn API</small>
      </div>
      <div>
        <ShieldCheck size={21} />
        <span>Số lần thử tối đa</span>
        <strong>3 lần</strong>
        <small>Lỗi vẫn được lưu để kiểm tra</small>
      </div>
    </div>
  );
}
