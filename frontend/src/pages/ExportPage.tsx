import { useEffect, useRef, useState } from "react";
import {
  Archive,
  Download,
  FolderArchive,
  HardDriveUpload,
  ShieldCheck,
  UploadCloud,
} from "lucide-react";
import { PageHeader } from "../components/PageHeader";
import { useWorkflow } from "../features/workflow/WorkflowProvider";
import { api } from "../services/apiClient";

type UploadProgress = {
  total: number;
  processed: number;
  uploaded: number;
  failed: number;
};

/** Suy mã SV từ tên file: bỏ đường dẫn, phần mở rộng và hậu tố như "-edited". */
function masvFromFileName(name: string) {
  const base = (name.split(/[\\/]/).pop() ?? name).replace(/\.[^.]+$/, "");
  return base.replace(/[-_ ]*(edited|banner|final|new|moi)$/i, "").trim();
}

const relPath = (f: File) => (f.webkitRelativePath || f.name).replace(/\\/g, "/");

/**
 * Ghép ảnh cần đẩy với đúng mã SV. Ưu tiên dùng `trang-thai/checkpoint.json`
 * (bản đồ studentCode ↔ newPhotoPath do chính bước xuất ghi ra) để chính xác
 * tuyệt đối; không có JSON thì lùi về suy mã từ tên file trong thư mục anh-moi.
 */
async function resolveUploadPairs(
  all: File[],
): Promise<{ masv: string; file: File }[]> {
  const images = all.filter((f) => f.type.startsWith("image/"));
  const jsonFile = all.find(
    (f) => f.name === "checkpoint.json" || relPath(f).endsWith("trang-thai/checkpoint.json"),
  );
  if (jsonFile) {
    try {
      const data = JSON.parse(await jsonFile.text()) as {
        rows?: { studentCode?: string; newPhotoPath?: string }[];
      };
      const pairs: { masv: string; file: File }[] = [];
      for (const row of data.rows ?? []) {
        if (!row.studentCode || !row.newPhotoPath) continue;
        const target = row.newPhotoPath.replace(/\\/g, "/");
        // Tìm theo mọi file (JSON đã đảm bảo đây là ảnh) để không phụ thuộc
        // việc trình duyệt có gán đúng mime cho file trong thư mục hay không.
        const file = all.find((f) => relPath(f).endsWith(target));
        if (file) pairs.push({ masv: String(row.studentCode), file });
      }
      if (pairs.length) return pairs;
    } catch {
      /* JSON hỏng thì lùi về suy tên file bên dưới */
    }
  }
  const fromFolder = all.some((f) => f.webkitRelativePath);
  let picked = images;
  if (fromFolder) {
    const inAnhMoi = images.filter((f) => relPath(f).includes("anh-moi/"));
    if (inAnhMoi.length) picked = inAnhMoi;
  }
  return picked.map((f) => ({ masv: masvFromFileName(f.name), file: f }));
}

type ExportResult = {
  files: number;
  students: number;
  sourcePhotos: number;
  generatedImages: number;
  approvedImages: number;
  failedJobs: number;
  resumableJobs: number;
  packageErrors: number;
  size: number;
  fileName: string;
  url: string;
};

export function ExportPage() {
  const { campaign, approvedCount } = useWorkflow();
  const [result, setResult] = useState<ExportResult>();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<UploadProgress>();
  const [uploadErrors, setUploadErrors] = useState<{ masv: string; error: string }[]>([]);
  const [uploadDone, setUploadDone] = useState(false);
  const [localUploading, setLocalUploading] = useState(false);
  const [localProgress, setLocalProgress] = useState<{
    total: number;
    done: number;
    uploaded: number;
    failed: number;
  }>();
  const [localErrors, setLocalErrors] = useState<{ masv: string; error: string }[]>([]);
  const [localDone, setLocalDone] = useState(false);
  const [singleMasv, setSingleMasv] = useState("");
  const [singleFile, setSingleFile] = useState<File | null>(null);
  const [singleBusy, setSingleBusy] = useState(false);
  const [singleResult, setSingleResult] = useState("");
  const localInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const singleInputRef = useRef<HTMLInputElement>(null);
  const uploadSingle = async () => {
    const masv = singleMasv.trim();
    if (!masv || !singleFile || singleBusy) return;
    try {
      setSingleBusy(true);
      setSingleResult("");
      setError("");
      const r = await api.uploadLocalPhoto(masv, singleFile);
      if (r.ok) {
        setSingleResult(`✓ Đã đẩy ảnh cho mã ${masv} thành công.`);
        setSingleFile(null);
      } else {
        setSingleResult(
          `✗ Mã ${masv}: HTTP ${r.status}${r.message ? ` — ${r.message}` : ""}`,
        );
      }
    } catch (reason) {
      setSingleResult(
        reason instanceof Error ? `✗ ${reason.message}` : "✗ Lỗi không xác định.",
      );
    } finally {
      setSingleBusy(false);
    }
  };
  // webkitdirectory không có trong kiểu React nên gắn thuộc tính qua ref.
  useEffect(() => {
    folderInputRef.current?.setAttribute("webkitdirectory", "");
    folderInputRef.current?.setAttribute("directory", "");
  }, []);
  const uploadLocal = async (files: File[]) => {
    let uploaded = 0;
    let failed = 0;
    let done = 0;
    const errs: { masv: string; error: string }[] = [];
    try {
      setLocalUploading(true);
      setLocalDone(false);
      setLocalErrors([]);
      setError("");
      const pairs = await resolveUploadPairs(files);
      if (!pairs.length) {
        const hasJson = files.some((f) => f.name === "checkpoint.json");
        const imgs = files.filter((f) => /\.(png|jpe?g|webp)$/i.test(f.name)).length;
        setError(
          `Không ghép được ảnh để đẩy. Đã chọn ${files.length} file (` +
            `${imgs} ảnh, checkpoint.json: ${hasJson ? "có" : "không"}). ` +
            "Hãy chọn đúng thư mục gói cứu hộ (chứa anh-moi) hoặc thư mục anh-moi.",
        );
        return;
      }
      setLocalProgress({ total: pairs.length, done: 0, uploaded: 0, failed: 0 });
      const CONCURRENCY = 4;
      for (let i = 0; i < pairs.length; i += CONCURRENCY) {
        await Promise.all(
          pairs.slice(i, i + CONCURRENCY).map(async ({ masv, file }) => {
            try {
              if (!masv) throw new Error("Không suy được mã SV từ tên file");
              const r = await api.uploadLocalPhoto(masv, file);
              if (r.ok) uploaded += 1;
              else {
                failed += 1;
                errs.push({
                  masv,
                  error: `HTTP ${r.status}${r.message ? `: ${r.message}` : ""}`,
                });
              }
            } catch (reason) {
              failed += 1;
              errs.push({
                masv: masv || file.name,
                error: reason instanceof Error ? reason.message : "Lỗi",
              });
            } finally {
              done += 1;
              setLocalProgress({ total: pairs.length, done, uploaded, failed });
            }
          }),
        );
      }
      setLocalErrors(errs.slice(0, 50));
      setLocalDone(true);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? `Lỗi khi đẩy gói local: ${reason.message}`
          : "Lỗi không xác định khi đẩy gói local.",
      );
    } finally {
      setLocalUploading(false);
    }
  };
  const uploadApproved = async () => {
    if (!campaign?.id || uploading) return;
    const LIMIT = 20;
    let offset = 0;
    let uploaded = 0;
    let failed = 0;
    let total = 0;
    const errs: { masv: string; error: string }[] = [];
    try {
      setUploading(true);
      setUploadDone(false);
      setUploadErrors([]);
      setError("");
      setUploadProgress({ total: 0, processed: 0, uploaded: 0, failed: 0 });
      // Gọi lặp theo lô cho tới khi máy chủ báo done, cập nhật tiến trình dần.
      for (;;) {
        const batch = await api.uploadApprovedBatch(campaign.id, offset, LIMIT);
        total = batch.total;
        uploaded += batch.uploaded;
        failed += batch.failed;
        errs.push(...batch.errors);
        offset += LIMIT;
        setUploadProgress({
          total,
          processed: Math.min(offset, total),
          uploaded,
          failed,
        });
        if (batch.done) break;
      }
      setUploadErrors(errs.slice(0, 50));
      setUploadDone(true);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Không tải ảnh lên được.",
      );
    } finally {
      setUploading(false);
    }
  };
  const createExport = async () => {
    if (!campaign?.id) return;
    try {
      setCreating(true);
      setError("");
      setResult(await api.createExport(campaign.id));
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Không đóng gói được ảnh.",
      );
    } finally {
      setCreating(false);
    }
  };
  return (
    <section className="page-surface">
      <PageHeader
        eyebrow="BƯỚC 7"
        title="Xuất gói cứu hộ và bàn giao"
        description="Tạo snapshot đầy đủ ngay cả khi API đang lỗi: dữ liệu Excel, ảnh nguồn, ảnh đã tạo và checkpoint để đối chiếu khi tiếp tục."
        aside={
          <span className="page-chip">
            {approvedCount.toLocaleString("vi-VN")} ảnh đã chấp nhận
          </span>
        }
      />
      <div className="export-card">
        <div className="export-icon">
          <FolderArchive size={34} />
        </div>
        <div>
          <h2>Gói ZIP toàn vẹn tại thời điểm xuất</h2>
          <p>
            Bao gồm <strong>danh-sach-ban-giao.xlsx</strong>, thư mục <strong>anh-cu</strong>
            (ảnh gốc đã nộp), <strong>anh-moi</strong> (mọi banner đã tạo được) và
            <strong> trang-thai/checkpoint.json</strong>. Sinh viên chưa có ảnh hoặc đang lỗi vẫn có
            một dòng đầy đủ trong Excel.
          </p>
        </div>
        <button
          className="primary-button"
          disabled={creating || !campaign?.id}
          onClick={createExport}
        >
          <Archive size={17} /> {creating ? "Đang đóng gói..." : "Xuất gói hiện tại"}
        </button>
      </div>
      <div className="export-card">
        <div className="export-icon">
          <UploadCloud size={34} />
        </div>
        <div>
          <h2>Tải ngược ảnh đã duyệt lên hệ thống đăng ký</h2>
          <p>
            Đẩy toàn bộ ảnh <strong>đã duyệt (APPROVED)</strong> của đợt này lên
            hệ thống đăng ký tốt nghiệp theo từng mã sinh viên. Ảnh chưa duyệt sẽ
            được bỏ qua. Có thể chạy lại nhiều lần (cập nhật đè, an toàn).
          </p>
        </div>
        <button
          className="primary-button"
          disabled={uploading || !campaign?.id}
          onClick={uploadApproved}
        >
          <UploadCloud size={17} />{" "}
          {uploading ? "Đang tải lên..." : "Tải ngược lên API"}
        </button>
      </div>
      {uploadProgress && (
        <div className="export-result">
          <div>
            <strong>
              {uploadDone ? "Đã tải xong" : "Đang tải lên"}:{" "}
              {uploadProgress.uploaded.toLocaleString("vi-VN")} /{" "}
              {uploadProgress.total.toLocaleString("vi-VN")} ảnh
            </strong>
            <div
              className="upload-progress-bar"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={uploadProgress.total}
              aria-valuenow={uploadProgress.processed}
            >
              <span
                style={{
                  width: `${uploadProgress.total ? Math.min(100, (uploadProgress.processed / uploadProgress.total) * 100) : 0}%`,
                }}
              />
            </div>
            <span>
              Đã xử lý {uploadProgress.processed.toLocaleString("vi-VN")} /{" "}
              {uploadProgress.total.toLocaleString("vi-VN")}
              {uploadProgress.failed
                ? ` · ${uploadProgress.failed.toLocaleString("vi-VN")} ảnh lỗi`
                : ""}
            </span>
          </div>
        </div>
      )}
      {uploadErrors.length > 0 && (
        <div className="inline-error" role="alert">
          <strong>Một số ảnh không tải được ({uploadErrors.length}):</strong>
          <ul>
            {uploadErrors.slice(0, 10).map((item) => (
              <li key={item.masv}>
                {item.masv}: {item.error}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="export-card">
        <div className="export-icon">
          <HardDriveUpload size={34} />
        </div>
        <div>
          <h2>Đẩy gói ảnh từ máy (local) lên</h2>
          <p>
            Chọn cả <strong>thư mục gói cứu hộ</strong> đã tải về (chứa{" "}
            <code>anh-moi</code> và <code>trang-thai/checkpoint.json</code>). Hệ
            thống đọc <strong>checkpoint.json</strong> để ghép đúng mã sinh viên
            với từng ảnh và đẩy lên; tự bỏ qua <code>anh-cu</code>. Không có JSON
            thì suy mã từ tên file (<code>190169.png</code> → masv{" "}
            <code>190169</code>).
          </p>
        </div>
        <div className="export-actions">
          <button
            className="primary-button"
            disabled={localUploading}
            onClick={() => folderInputRef.current?.click()}
          >
            <HardDriveUpload size={17} />{" "}
            {localUploading ? "Đang đẩy lên..." : "Chọn thư mục gói"}
          </button>
          <button
            className="secondary-button"
            disabled={localUploading}
            onClick={() => localInputRef.current?.click()}
          >
            Chọn ảnh lẻ
          </button>
        </div>
        <input
          ref={folderInputRef}
          type="file"
          hidden
          onChange={(event) => {
            // Chụp file vào mảng TRƯỚC khi reset value: `event.target.files` là
            // danh sách sống, reset value có thể làm nó rỗng ngay lập tức.
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            if (files.length) void uploadLocal(files);
          }}
        />
        <input
          ref={localInputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            if (files.length) void uploadLocal(files);
          }}
        />
      </div>
      {localProgress && (
        <div className="export-result">
          <div>
            <strong>
              {localDone ? "Đã đẩy xong" : "Đang đẩy lên"}:{" "}
              {localProgress.uploaded.toLocaleString("vi-VN")} /{" "}
              {localProgress.total.toLocaleString("vi-VN")} ảnh
            </strong>
            <div
              className="upload-progress-bar"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={localProgress.total}
              aria-valuenow={localProgress.done}
            >
              <span
                style={{
                  width: `${localProgress.total ? Math.min(100, (localProgress.done / localProgress.total) * 100) : 0}%`,
                }}
              />
            </div>
            <span>
              Đã xử lý {localProgress.done.toLocaleString("vi-VN")} /{" "}
              {localProgress.total.toLocaleString("vi-VN")}
              {localProgress.failed
                ? ` · ${localProgress.failed.toLocaleString("vi-VN")} ảnh lỗi`
                : ""}
            </span>
          </div>
        </div>
      )}
      {localErrors.length > 0 && (
        <div className="inline-error" role="alert">
          <strong>Một số ảnh không đẩy được ({localErrors.length}):</strong>
          <ul>
            {localErrors.slice(0, 10).map((item) => (
              <li key={item.masv}>
                {item.masv}: {item.error}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="export-card">
        <div className="export-icon">
          <UploadCloud size={34} />
        </div>
        <div>
          <h2>Đẩy một ảnh lẻ theo mã sinh viên</h2>
          <p>
            Nhập <strong>mã SV</strong> và chọn đúng ảnh cần đẩy — dùng khi cập
            nhật lẻ 1 người (ví dụ ảnh sửa tay cho ca ảnh gốc hỏng), không cần
            theo gói hay đặt tên file theo mã.
          </p>
          <div className="single-upload">
            <input
              type="text"
              value={singleMasv}
              disabled={singleBusy}
              onChange={(event) => setSingleMasv(event.target.value)}
              placeholder="Mã SV (vd 221099)"
            />
            <button
              type="button"
              className="secondary-button"
              disabled={singleBusy}
              onClick={() => singleInputRef.current?.click()}
            >
              {singleFile ? singleFile.name : "Chọn ảnh"}
            </button>
            <button
              type="button"
              className="primary-button"
              disabled={singleBusy || !singleMasv.trim() || !singleFile}
              onClick={() => void uploadSingle()}
            >
              <UploadCloud size={16} /> {singleBusy ? "Đang đẩy..." : "Đẩy lên"}
            </button>
            <input
              ref={singleInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0] ?? null;
                event.target.value = "";
                setSingleFile(file);
                setSingleResult("");
              }}
            />
          </div>
          {singleResult && (
            <p
              className={
                singleResult.startsWith("✓")
                  ? "single-upload-ok"
                  : "single-upload-err"
              }
            >
              {singleResult}
            </p>
          )}
        </div>
      </div>
      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}
      {result && (
        <div className="export-result">
          <div>
            <strong>{result.fileName}</strong>
            <span>
              {result.students.toLocaleString("vi-VN")} sinh viên · {" "}
              {result.generatedImages.toLocaleString("vi-VN")} ảnh mới · {" "}
              {result.sourcePhotos.toLocaleString("vi-VN")} ảnh cũ · {" "}
              {(result.size / 1024 / 1024).toFixed(1)} MB
            </span>
            <span>
              <ShieldCheck size={14} /> {result.resumableJobs.toLocaleString("vi-VN")} job có thể tiếp tục
              {result.failedJobs ? ` · ${result.failedJobs.toLocaleString("vi-VN")} job đang lỗi` : ""}
              {result.packageErrors ? ` · ${result.packageErrors.toLocaleString("vi-VN")} tệp thiếu` : ""}
            </span>
          </div>
          <a className="primary-button" href={result.url} download>
            <Download size={17} /> Tải gói ZIP
          </a>
        </div>
      )}
    </section>
  );
}
