import { useState } from "react";

const REASONS = [
  "Sai khuôn mặt",
  "Sai vóc dáng hoặc giới tính",
  "Lỗi tay hoặc chi tiết",
  "Sai bố cục",
];

export function RejectPanel({
  busy,
  onCancel,
  onConfirm,
}: {
  busy: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [note, setNote] = useState("");
  const submit = () => {
    const value = note.trim();
    if (value) onConfirm(value);
  };

  return (
    <div className="reject-panel" role="dialog" aria-label="Loại và tạo lại ảnh">
      <strong>Loại ảnh và tạo lại</strong>
      <span>Ghi chú sẽ được gửi kèm prompt của lần tạo lại.</span>
      <div className="reject-reason-chips">
        {REASONS.map((reason) => (
          <button
            key={reason}
            type="button"
            disabled={busy}
            className={note === reason ? "selected" : ""}
            onClick={() => setNote(reason)}
          >
            {reason}
          </button>
        ))}
      </div>
      <textarea
        value={note}
        disabled={busy}
        rows={4}
        autoFocus
        placeholder="Ví dụ: Giữ đúng khuôn mặt và nước da ảnh gốc; vai nam rộng tự nhiên, không dùng dáng nữ."
        aria-label="Ghi chú tạo lại ảnh"
        onChange={(event) => setNote(event.target.value)}
      />
      <div className="reject-panel-actions">
        <button className="cancel-reject" type="button" disabled={busy} onClick={onCancel}>
          Hủy
        </button>
        <button
          className="confirm-reject"
          type="button"
          disabled={busy || !note.trim()}
          onClick={submit}
        >
          {busy ? "Đang xếp tạo lại..." : "Loại & tạo lại"}
        </button>
      </div>
    </div>
  );
}
