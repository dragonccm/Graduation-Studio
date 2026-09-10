import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, ImagePlus, Loader2, ScanLine, Upload } from "lucide-react";
import { PageHeader } from "../components/PageHeader";
import { api, type LedRepairRun } from "../services/apiClient";
import "./LedRepairPage.css";

const origin = new URL(import.meta.env.VITE_API_URL ?? "http://127.0.0.1:3001/api").origin;
const fileUrl = (url: string) => `${origin}${url}`;

export function LedRepairPage() {
  const [file, setFile] = useState<File | null>(null);
  const [run, setRun] = useState<LedRepairRun | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { void api.ledRepairRuns().then((runs) => setRun(runs[0] ?? null)).catch(() => undefined).finally(() => setLoading(false)); }, []);
  useEffect(() => {
    if (!run || ["completed", "failed"].includes(run.status)) return;
    const timer = window.setInterval(() => void api.ledRepairRun(run.id).then(setRun).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Không thể cập nhật tiến độ.")), 1500);
    return () => window.clearInterval(timer);
  }, [run?.id, run?.status]);

  const upload = async () => {
    if (!file) return;
    try { setUploading(true); setError(""); setRun(await api.uploadLedRepairZip(file)); setFile(null); if (input.current) input.current.value = ""; }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Không thể tải ZIP lên."); }
    finally { setUploading(false); }
  };
  const done = (run?.completed ?? 0) + (run?.failed ?? 0);
  const progress = run?.sourceCount ? Math.round((done / run.sourceCount) * 100) : 0;

  const handleDownload = async (url: string, filename: string) => {
    try {
      const res = await fetch(url);
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
    } catch {
      window.open(url, "_blank");
    }
  };

  return <section className="page-surface led-repair-page">
    <PageHeader eyebrow="PHỤC HỒI ẢNH SỰ KIỆN · AI" title="Khử sọc LED hàng loạt" description="Tải một ZIP ảnh gốc. AI tạo bản phục hồi riêng trong failed_img để duyệt; ảnh gốc luôn được giữ nguyên." />
    <section className="led-upload-card">
      <div className="led-upload-icon"><ScanLine size={30}/></div>
      <div><strong>ZIP ảnh bị sọc</strong><p>Nhận JPG, PNG, WEBP trong ZIP. AI xử lý từng ảnh; không thay thế hay xóa ảnh gốc.</p></div>
      <input ref={input} className="visually-hidden-file-input" id="led-zip" type="file" accept=".zip,application/zip" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
      <label className="secondary-button" htmlFor="led-zip"><ImagePlus size={17}/> Chọn ZIP</label>
      <span className="led-file-name">{file ? `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB` : "Chưa chọn tệp"}</span>
      <button className="primary-button" disabled={!file || uploading} onClick={() => void upload()}>{uploading ? <Loader2 className="spin" size={17}/> : <Upload size={17}/>} {uploading ? "Đang tải ZIP…" : "AI phục hồi LED"}</button>
    </section>
    {run && <section className="led-run-card" aria-live="polite">
      <div className="led-run-heading"><div><span>PHIÊN {run.id}</span><h2>{run.status === "completed" ? "Đã xử lý xong" : run.status === "failed" ? "Không thể xử lý" : run.status === "extracting" ? "Đang giải nén ZIP" : "Đang khử sọc LED"}</h2></div>{run.status === "completed" ? <CheckCircle2 color="#198754" size={26}/> : run.status === "failed" ? <AlertTriangle color="#c2410c" size={26}/> : <Loader2 className="spin" size={26}/>}</div>
      {run.status !== "failed" && <><div className="led-progress-track"><b style={{ width: `${progress}%` }} /></div><div className="led-run-stats"><strong>{done.toLocaleString("vi-VN")} / {run.sourceCount.toLocaleString("vi-VN")}</strong><span>ảnh đã xử lý · {run.failed.toLocaleString("vi-VN")} ảnh lỗi</span><span>{progress}%</span></div></>}
      {run.error && <p className="inline-error">{run.error}</p>}
      {run.status === "completed" && <div className="led-output-path"><Download size={17}/><span>Kết quả: <code>failed_img/{run.outputFolder}</code></span></div>}
    </section>}
    {!loading && run?.samples.length ? <section className="led-preview-section"><div><span>KIỂM TRA MẪU</span><h2>Ảnh gốc và ảnh đã xử lý</h2></div><div className="led-preview-grid">{run.samples.map((sample) => <article key={sample.repairedUrl}><div className="led-compare"><figure><img src={fileUrl(sample.originalUrl)} alt={`Ảnh gốc ${sample.name}`} /><figcaption>Gốc</figcaption></figure><figure><img src={fileUrl(sample.repairedUrl)} alt={`Ảnh đã khử sọc ${sample.name}`} /><figcaption>Đã xử lý</figcaption></figure></div><button type="button" className="icon-text-button" onClick={() => void handleDownload(fileUrl(sample.repairedUrl), sample.name)}><Download size={15}/> Tải ảnh này</button></article>)}</div></section> : null}
    {error && <div className="inline-error">{error}</div>}
  </section>;
}
