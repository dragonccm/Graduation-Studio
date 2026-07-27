import { Check, Eye, Upload, UserRound, X } from "lucide-react";

export function ReviewActions({
  busy,
  onApprove,
  onReject,
  onSuspicious,
  onUseOriginal,
  onUploadManual,
  uploading,
}: {
  busy: boolean;
  onApprove: () => void;
  onReject: () => void;
  onSuspicious: () => void;
  /** Chỉ có ở hàng duyệt lễ phục: duyệt đạt nhưng dùng ảnh gốc thay ảnh AI. */
  onUseOriginal?: () => void;
  /** Chỉ có ở hàng duyệt lễ phục: tải ảnh tay lên thay ảnh AI. */
  onUploadManual?: () => void;
  uploading?: boolean;
}) {
  return (
    <div className="review-actions">
      <button
        className="review-button approve"
        disabled={busy}
        onClick={onApprove}
      >
        <Check size={18} />
        <span>
          Chấp nhận<kbd>A</kbd>
        </span>
      </button>
      {onUseOriginal && (
        <button
          className="review-button use-original"
          disabled={busy}
          onClick={onUseOriginal}
          title="Duyệt đạt nhưng lấy ảnh gốc sinh viên làm ảnh nguồn thay cho ảnh AI"
        >
          <UserRound size={18} />
          <span>
            Dùng ảnh gốc<kbd>O</kbd>
          </span>
        </button>
      )}
      {onUploadManual && (
        <button
          className="review-button upload-manual"
          disabled={busy}
          onClick={onUploadManual}
          title="Tải ảnh tự chỉnh tay lên để thay ảnh AI; ảnh vẫn ở hàng duyệt để bấm Chấp nhận"
        >
          <Upload size={18} />
          <span>{uploading ? "Đang tải..." : "Tải ảnh lên"}</span>
        </button>
      )}
      <button
        className="review-button suspicious"
        disabled={busy}
        onClick={onSuspicious}
      >
        <Eye size={18} />
        <span>
          Cần soi kỹ<kbd>S</kbd>
        </span>
      </button>
      <button
        className="review-button reject"
        disabled={busy}
        onClick={onReject}
      >
        <X size={18} />
        <span>
          Loại ảnh<kbd>R</kbd>
        </span>
      </button>
    </div>
  );
}
