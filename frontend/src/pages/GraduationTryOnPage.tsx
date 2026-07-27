import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Download, FileImage, Loader2, Pause, Play, RefreshCw, RotateCcw, Shirt, Sparkles, Upload, UserPlus, Users } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { PageHeader } from "../components/PageHeader";
import { useWorkflow } from "../features/workflow/WorkflowProvider";
import { api, type MajorGroup } from "../services/apiClient";
import type { BatchRecord } from "../features/workflow/types";

/** A self-contained, real-API composer for the one-garment graduation workflow. */
export function GraduationTryOnPage() {
  const navigate = useNavigate();
  const { campaign, selectedMajorKeys, setSelectedMajorKeys, setStudents, graduationScopeIds, setGraduationScopeIds, startNewCampaign, activeWorkspace, workspaceCampaigns, openWorkspace, restoringWorkspace } = useWorkflow();
  const [majors, setMajors] = useState<MajorGroup[]>([]);
  const [apiEligible, setApiEligible] = useState<number | null>(null);
  const [gown, setGown] = useState<File | null>(null);
  const [limit, setLimit] = useState("");
  const [allStudents, setAllStudents] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [outfitBatches, setOutfitBatches] = useState<BatchRecord[]>([]);
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [trackingAt, setTrackingAt] = useState<Date | null>(null);

  const selectedTotal = useMemo(
    () => majors.filter((major) => selectedMajorKeys.includes(major.key)).reduce((sum, major) => sum + major.eligible, 0),
    [majors, selectedMajorKeys],
  );
  const tracking = useMemo(() => ({
    total: outfitBatches.reduce((sum, batch) => sum + (batch.size ?? 0), 0),
    completed: outfitBatches.reduce((sum, batch) => sum + (batch.completed ?? 0), 0),
    failed: outfitBatches.reduce((sum, batch) => sum + (batch.failed ?? 0), 0),
    pending: outfitBatches.reduce((sum, batch) => sum + (batch.pending ?? 0), 0),
  }), [outfitBatches]);

  /** Chỉ nền mờ khi người dùng chủ động tải; nhịp tự động 8 giây chạy im để
   * bảng không nhấp nháy. Mốc giờ bên dưới cho biết số liệu mới tới đâu. */
  const loadTracking = useCallback(async (silent = false) => {
    if (!campaign?.id) return;
    try {
      if (!silent) setTrackingLoading(true);
      const next = await api.listOutfitBatches(campaign.id);
      setOutfitBatches(next);
      setTrackingAt(new Date());
    } finally { if (!silent) setTrackingLoading(false); }
  }, [campaign?.id]);

  const loadCatalog = async () => {
    if (!campaign?.id) return;
    try {
      setError("");
      const result = await api.listExternalStudents(campaign.id, { page: 1, pageSize: 1, eligibleOnly: true });
      setMajors(result.majors.filter((major) => major.eligible > 0));
      setApiEligible(result.total);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không tải được danh sách sinh viên từ API.");
    }
  };

  useEffect(() => {
    if (activeWorkspace !== "graduation" || workspaceCampaigns.graduation?.id !== campaign?.id) { void openWorkspace("graduation"); return; }
    void loadCatalog();
  }, [campaign?.id, activeWorkspace, workspaceCampaigns.graduation?.id]);
  useEffect(() => {
    void loadTracking();
    const timer = window.setInterval(() => void loadTracking(true), 8000);
    return () => window.clearInterval(timer);
  }, [loadTracking]);

  const run = async (work: () => Promise<string>) => {
    try {
      setBusy(true); setError(""); setMessage(await work());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Thao tác không thành công.");
    } finally { setBusy(false); }
  };

  const toggleMajor = (key: string) => {
    setSelectedMajorKeys(selectedMajorKeys.includes(key)
      ? selectedMajorKeys.filter((item) => item !== key)
      : [...selectedMajorKeys, key]);
  };
  const controlBatch = (id: string, action: "pause" | "resume" | "retry") => void run(async () => {
    if (action === "pause") await api.pauseBatch(id);
    else if (action === "resume") await api.resumeBatch(id);
    else await api.startBatch(id);
    await loadTracking();
    return action === "pause" ? "Đã tạm dừng lô lễ phục." : action === "resume" ? "Đã tiếp tục lô lễ phục." : "Đã đưa lại phần lỗi vào hàng đợi.";
  });

  if (!campaign?.id) return <section className="page-surface"><PageHeader eyebrow="GHÉP LỄ PHỤC" title="Chưa có đợt ghép lễ phục" description="Tạo một đợt độc lập để ảnh nguồn, lô tạo, hàng duyệt và Excel không lẫn với banner." /><div className="empty-state"><Shirt size={40}/><h2>Bắt đầu luồng lễ phục riêng</h2><p>Không cần banner mẫu hoặc mẫu bằng tốt nghiệp.</p><button className="primary-button" onClick={() => navigate("/campaign?workflow=graduation")}>Tạo đợt ghép lễ phục →</button></div></section>;

  return <section className="page-surface graduation-tryon-page">
    <PageHeader eyebrow="COMPOSER · API SINH VIÊN" title="Ghép lễ phục" description="Workspace lễ phục độc lập: tải lại trang vẫn giữ đợt đang chọn và đồng bộ tiến độ trực tiếp từ máy chủ." aside={<button className="secondary-button" disabled={busy || restoringWorkspace} onClick={() => { startNewCampaign("graduation"); navigate("/campaign?workflow=graduation"); }}>Tạo đợt lễ phục mới</button>} />

    <div className="tryon-progress" aria-label="Các bước ghép lễ phục"><span>01 Chọn nguồn</span><i /><span>02 Mẫu lễ phục</span><i /><span>03 Tạo & duyệt</span></div>

    <section className="tryon-composer-card">
      <div className="tryon-composer-heading"><div><Users size={21}/><div><strong>Nguồn sinh viên thật</strong><p>Chỉ hiển thị hồ sơ có xác nhận tham dự, đồng ý sửa ảnh và có ảnh đăng ký.</p></div></div><button className="icon-text-button" onClick={() => void loadCatalog()} disabled={busy}><RefreshCw size={16}/> Làm mới API</button></div>
      <div className="tryon-stat-row"><span><strong>{apiEligible?.toLocaleString("vi-VN") ?? "—"}</strong> đủ điều kiện từ API</span><span><strong>{selectedTotal.toLocaleString("vi-VN")}</strong> trong các ngành đang chọn</span></div>
      <div className="major-picker" aria-label="Chọn ngành sinh viên">
        {majors.map((major) => <button type="button" key={major.key} className={selectedMajorKeys.includes(major.key) ? "selected" : ""} onClick={() => toggleMajor(major.key)} disabled={busy}><span>{major.label}</span><b>{major.eligible.toLocaleString("vi-VN")}</b></button>)}
      </div>
      <div className="tryon-import-controls"><label><input type="checkbox" checked={allStudents} disabled={busy} onChange={(event) => setAllStudents(event.target.checked)} /> Nhập toàn bộ ngành đã chọn</label><label>Số lượng thử nghiệm<input type="number" min={1} placeholder="Ví dụ: 10" value={limit} disabled={allStudents || busy} onChange={(event) => setLimit(event.target.value)} /></label><button className="primary-button" disabled={busy || !selectedMajorKeys.length || (!allStudents && !limit)} onClick={() => void run(async () => { const result = await api.importExternalStudents(campaign.id!, { majors: selectedMajorKeys, limit: allStudents ? undefined : Number(limit) }); setStudents(result.students); setGraduationScopeIds(result.students.map((student) => student.id)); return `Đã nhập ${result.count.toLocaleString("vi-VN")} sinh viên và lưu ${result.photos.downloaded.toLocaleString("vi-VN")} ảnh nguồn từ API.`; })}><Download size={17}/> Nhập ảnh nguồn</button></div>
    </section>

    <section className="tryon-composer-card gown-card">
      <div className="tryon-composer-heading"><div><Shirt size={21}/><div><strong>Mẫu lễ phục cố định</strong><p>Prompt “thay đồ” chỉ lấy kiểu dáng, màu sắc, hoạ tiết và chất liệu của ảnh này.</p></div></div></div>
      <div className={`gown-upload-zone${gown ? " has-file" : ""}`}>
        <input id="graduation-template-input" className="visually-hidden-file-input" type="file" accept="image/*" onChange={(event) => setGown(event.target.files?.[0] ?? null)} />
        <label htmlFor="graduation-template-input" className="gown-upload-trigger">
          <span className="gown-upload-icon">{gown ? <CheckCircle2 size={23} /> : <FileImage size={23} />}</span>
          <span><strong>{gown ? "Đã chọn ảnh mẫu" : "Chọn ảnh lễ phục"}</strong><small>PNG, JPG hoặc WEBP · dùng một ảnh chụp phẳng, rõ trang phục</small></span>
          <span className="gown-browse">Duyệt tệp</span>
        </label>
        <div className="gown-file-status"><span>{gown ? gown.name : "Chưa có tệp nào được chọn"}</span>{gown && <b>{Math.ceil(gown.size / 1024).toLocaleString("vi-VN")} KB</b>}</div>
        <button className="primary-button" disabled={busy || !gown} onClick={() => void run(async () => { await api.uploadTemplate(campaign.id!, "graduation", gown!); return "Đã lưu ảnh mẫu lễ phục cho luồng này."; })}><Upload size={17}/> Lưu mẫu lễ phục</button>
      </div>
    </section>

    <section className="tryon-run-card"><div><Sparkles size={25}/><div><strong>Tạo ảnh lễ phục</strong><p>Chỉ chạy đúng phạm vi đã nhập cho luồng này ({graduationScopeIds.length.toLocaleString("vi-VN")} sinh viên), không lẫn dữ liệu banner hay ngành đã bỏ chọn. Sinh viên <strong>Y khoa</strong> luôn bị loại khỏi luồng này — họ xử lý ở <strong>luồng banner</strong>.</p></div></div><button className="primary-button" disabled={busy || !graduationScopeIds.length} onClick={() => void run(async () => { const prepared = await api.prepareGraduationOutfits(campaign.id!, graduationScopeIds); for (const id of prepared.batchIds) await api.startBatch(id); await loadTracking(); return prepared.jobs ? `Đã đưa ${prepared.jobs.toLocaleString("vi-VN")} ảnh vào hàng đợi.` : "Các ảnh lễ phục đã được chuẩn bị từ trước."; })}><Play size={17}/> Chạy tạo ảnh</button></section>

    <section className="tryon-tracker" aria-live="polite">
      <div className="tryon-tracker-heading"><div><span>THEO DÕI TRỰC TIẾP</span><strong>Lô ghép lễ phục</strong></div><div className="tryon-tracker-actions"><button type="button" className="icon-text-button" disabled={busy || trackingLoading} onClick={() => void run(async () => { const r = await api.syncNewGraduation(campaign.id!); await loadTracking(); await loadCatalog(); return r.newJobs ? `Đã nạp ${r.imported.toLocaleString("vi-VN")} sinh viên mới từ API và chèn ${r.newJobs.toLocaleString("vi-VN")} ảnh vào ${r.batches.map((b) => `${b.name}${b.created ? " (lô mới)" : ""}`).join(", ")}.${r.skippedBannerOnly ? ` Bỏ qua ${r.skippedBannerOnly.toLocaleString("vi-VN")} sinh viên Y khoa (luồng banner).` : ""}` : r.message; })}><UserPlus size={16}/> Nạp thêm từ API</button><button type="button" className="icon-text-button" disabled={busy || trackingLoading || !tracking.pending} onClick={() => { if (!window.confirm(`Đưa ảnh gốc của ${tracking.pending.toLocaleString("vi-VN")} sinh viên chưa có ảnh ghép thẳng qua hàng duyệt?\n\nCác ảnh này sẽ KHÔNG được tạo bằng AI nữa. Ảnh nào duyệt không đạt thì bấm "Không đạt" ở màn duyệt để tạo lại như bình thường.`)) return; void run(async () => { const r = await api.useOriginalForPendingOutfits(campaign.id!); await loadTracking(); return r.errors.length ? `${r.message} ${r.errors.length} ảnh gốc lỗi: ${r.errors.slice(0, 5).map((e) => e.studentCode).join(", ")}.` : r.running ? `${r.message} Bỏ qua ${r.running} ảnh đang tạo dở.` : r.message; }); }}><FileImage size={16}/> Dùng ảnh gốc, khỏi tạo</button><button type="button" className="icon-text-button" disabled={busy || trackingLoading} onClick={() => void run(async () => { const result = await api.recoverGenerationQueue(campaign.id); await loadTracking(); return result.requeued ? `Đã khôi phục ${result.requeued} tác vụ dở dang.` : "Không có tác vụ dở dang cần khôi phục."; })}><RotateCcw size={16}/> Khôi phục</button><button type="button" className="icon-text-button" disabled={trackingLoading} onClick={() => void loadTracking()}><RefreshCw className={trackingLoading ? "spin" : ""} size={16}/> {trackingLoading ? "Đang tải…" : "Làm mới"}</button></div></div>
      <div className="tryon-tracker-freshness">{trackingLoading ? <><Loader2 className="spin" size={13}/> Đang lấy số liệu…</> : trackingAt ? `Số liệu lúc ${trackingAt.toLocaleTimeString("vi-VN")} · tự làm mới mỗi 8 giây` : "Chưa có số liệu."}</div>
      {!trackingAt && trackingLoading ? <div className="tryon-tracker-empty">Đang tải tiến độ các lô…</div> : <>
      <div className="tryon-tracker-summary"><div><strong>{tracking.total.toLocaleString("vi-VN")}</strong><span>ảnh trong các lô</span></div><div><strong>{tracking.completed.toLocaleString("vi-VN")}/{tracking.total.toLocaleString("vi-VN")}</strong><span>đã tạo xong</span></div><div><strong>{tracking.pending.toLocaleString("vi-VN")}</strong><span>còn chờ tạo</span></div><div><strong>{tracking.failed.toLocaleString("vi-VN")}</strong><span>ảnh lỗi</span></div></div>
      {outfitBatches.length ? <div className="tryon-batch-list">{outfitBatches.map((batch) => { const total = batch.size ?? 0; const complete = batch.completed ?? 0; const failed = batch.failed ?? 0; const pending = batch.pending ?? Math.max(0, total - complete - failed); /* Làm tròn xuống: 199/200 phải là 99%, không được hiện 100% khi chưa xong. */ const ratio = total ? (complete >= total ? 100 : Math.min(99, Math.floor((complete / total) * 100))) : 0; const label = batch.status === "processing" ? "Đang tạo" : batch.status === "completed" ? "Đã tạo xong" : batch.status === "queued" ? "Đang chờ" : batch.status === "failed" ? "Có ảnh lỗi" : batch.status === "paused" ? "Tạm dừng" : batch.status === "ready" ? "Sẵn sàng" : batch.status; return <div className="tryon-batch-row" key={batch.id}><div><strong>{batch.name}</strong><span>{complete.toLocaleString("vi-VN")} / {total.toLocaleString("vi-VN")} ảnh đã tạo{pending ? ` · ${pending.toLocaleString("vi-VN")} còn chờ` : ""}{failed ? ` · ${failed.toLocaleString("vi-VN")} lỗi` : ""}</span></div><div className="tryon-batch-progress"><i><b style={{ width: `${ratio}%` }} /></i><span>{ratio}%</span></div><em className={`batch-status ${batch.status}`}>{label}</em>{["queued", "processing"].includes(batch.status) ? <button className="tracker-row-action" disabled={busy} onClick={() => controlBatch(batch.id, "pause")}><Pause size={14}/> Tạm dừng</button> : batch.status === "paused" ? <button className="tracker-row-action" disabled={busy} onClick={() => controlBatch(batch.id, "resume")}><Play size={14}/> Tiếp tục</button> : batch.status === "failed" ? <button className="tracker-row-action" disabled={busy} onClick={() => controlBatch(batch.id, "retry")}><RotateCcw size={14}/> Tạo lại ảnh lỗi</button> : null}</div>; })}</div> : <div className="tryon-tracker-empty">Chưa có lô lễ phục. Nhập ảnh nguồn, lưu mẫu rồi bấm <b>Chạy tạo ảnh</b>.</div>}
      </>}
    </section>

    <section className="tryon-run-card export"><div><Download size={25}/><div><strong>Duyệt và xuất kết quả</strong><p>ZIP chỉ chứa job lễ phục: ảnh nguồn, ảnh đã tạo, XLSX, trạng thái duyệt và checkpoint. Banner không thể lẫn vào gói này.</p></div></div><div className="batch-footer-actions"><Link className="secondary-button" to="/review?kind=outfit">Duyệt lễ phục</Link><button className="secondary-button" disabled={busy} onClick={() => void run(async () => { const result = await api.createGraduationExport(campaign.id!); const link = document.createElement("a"); link.href = result.url; link.download = result.fileName; link.click(); return `Đã tạo gói lễ phục: ${result.students.toLocaleString("vi-VN")} sinh viên, ${result.generatedImages.toLocaleString("vi-VN")} ảnh tạo.`; })}>Xuất Excel & ảnh lễ phục</button></div></section>
    {message && <div className="progress-notice">{message}</div>}{error && <div className="inline-error">{error}</div>}
  </section>;
}
