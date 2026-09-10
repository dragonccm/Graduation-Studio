import { Check, Eye, Scissors, Upload, UserRound, X } from "lucide-react";
import { MaterialButton } from "../../components/MaterialButton";

type Props = {
  busy: boolean;
  onApprove: () => void;
  onReject: () => void;
  onSuspicious: () => void;
  onUseOriginal?: () => void;
  onUploadManual?: () => void;
  onRetryCutout?: () => void;
  onOpenEditor?: () => void;
  uploading?: boolean;
  cutoutBusy?: boolean;
};

/** Focused review toolbar: decide, optionally correct, or reject. */
export function ReviewActions({ busy, onApprove, onReject, onSuspicious, onUseOriginal, onUploadManual, onRetryCutout, onOpenEditor, uploading, cutoutBusy }: Props) {
  return (
    <section className="review-actions" aria-label="Thao tác duyệt ảnh">
      <div className="review-actions-bar">
        <MaterialButton className="review-button approve" variant="filled" disabled={busy} onClick={onApprove}>
          <Check size={18} /><span>Chấp nhận<kbd>A</kbd></span>
        </MaterialButton>
        <div className="review-action-tools">
          {onOpenEditor && <MaterialButton className="review-button edit-crop" variant="text" disabled={busy} onClick={onOpenEditor} title="Tool Cắt ảnh & Tách nền lại"><Scissors size={17} /><span>Tool Cắt & Tách Nền</span></MaterialButton>}
          {onRetryCutout && <MaterialButton className="review-button retry-cutout" variant="text" disabled={busy || cutoutBusy} onClick={onRetryCutout} title="Chạy lại tách nền"><Scissors size={17} /><span>{cutoutBusy ? "Đang tách…" : "Tách lại"}</span></MaterialButton>}
          {onUseOriginal && <MaterialButton className="review-button use-original" variant="text" disabled={busy} onClick={onUseOriginal} title="Duyệt đạt và dùng ảnh gốc"><UserRound size={17} /><span>Dùng ảnh gốc<kbd>O</kbd></span></MaterialButton>}
          {onUploadManual && <MaterialButton className="review-button upload-manual" variant="text" disabled={busy} onClick={onUploadManual} title="Tải ảnh đã chỉnh thủ công"><Upload size={17} /><span>{uploading ? "Đang tải…" : "Tải ảnh lên"}</span></MaterialButton>}
          <MaterialButton className="review-button suspicious" variant="text" disabled={busy} onClick={onSuspicious}><Eye size={17} /><span>Cần soi kỹ<kbd>S</kbd></span></MaterialButton>
        </div>
        <MaterialButton className="review-button reject" variant="text" disabled={busy} onClick={onReject}>
          <X size={17} /><span>Loại ảnh<kbd>R</kbd></span>
        </MaterialButton>
      </div>
    </section>
  );
}
