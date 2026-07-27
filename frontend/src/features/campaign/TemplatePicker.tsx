import { ImagePlus } from "lucide-react";

/**
 * Một ô chọn ảnh mẫu cấp đợt. `existingUrl` là ảnh đã tải lên từ trước: khi có
 * ảnh cũ thì không bắt chọn lại, chỉ chọn nếu muốn thay.
 */
export function TemplatePicker({
  title,
  hint,
  file,
  existingUrl,
  required,
  onPick,
}: {
  title: string;
  hint: string;
  file?: File;
  existingUrl?: string;
  required?: boolean;
  onPick: (file?: File) => void;
}) {
  const missing = !file && !existingUrl;
  return (
    <div className="template-field">
      <span className="field-title">{title}</span>
      <label className="template-picker">
        {existingUrl && !file ? (
          <img className="template-preview" src={existingUrl} alt={title} />
        ) : (
          <ImagePlus size={30} />
        )}
        <strong>
          {file ? file.name : existingUrl ? "Đã có ảnh mẫu — chọn để thay" : "Chọn ảnh"}
        </strong>
        <span>{hint}</span>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(event) => onPick(event.target.files?.[0])}
        />
      </label>
      {missing && (
        <small className={required ? "template-missing" : undefined}>
          {required
            ? "Phải chọn ảnh mẫu trước khi tiếp tục."
            : "Chưa có — cần ảnh này trước khi ghép áo."}
        </small>
      )}
    </div>
  );
}
