import { useEffect, useMemo, useState } from "react";
import {
  Calendar,
  Check,
  Download,
  FileImage,
  Play,
  RefreshCw,
  Shirt,
  Upload,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { PageHeader } from "../components/PageHeader";
import { MaterialButton } from "../components/MaterialButton";
import { useWorkflow } from "../features/workflow/WorkflowProvider";
import {
  api,
  type MajorGroup,
  type RegistrationPeriod,
} from "../services/apiClient";

type StepKey = "source" | "gown" | "run";

/** Composer ghép lễ phục — chuẩn bị nguồn & chạy tạo; tiến độ xem ở trang Duyệt. */
export function GraduationTryOnPage() {
  const navigate = useNavigate();
  const {
    campaign,
    selectedMajorKeys,
    setSelectedMajorKeys,
    students,
    setStudents,
    openCampaign,
    graduationScopeIds,
    setGraduationScopeIds,
    startNewCampaign,
    restoringWorkspace,
  } = useWorkflow();

  const [majors, setMajors] = useState<MajorGroup[]>([]);
  const [periods, setPeriods] = useState<RegistrationPeriod[]>([]);
  const [selectedPeriodId, setSelectedPeriodId] = useState<string>("");
  const [apiEligible, setApiEligible] = useState<number | null>(null);
  const [apiPreparable, setApiPreparable] = useState<number | null>(null);
  const [gown, setGown] = useState<File | null>(null);
  const [gownSaved, setGownSaved] = useState(false);
  const [limit, setLimit] = useState("");
  const [allStudents, setAllStudents] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [queuedJobs, setQueuedJobs] = useState(0);
  const [latestCampaign, setLatestCampaign] = useState<
    Awaited<ReturnType<typeof api.listCampaigns>>[number] | undefined
  >();
  const [openingLatestCampaign, setOpeningLatestCampaign] = useState(false);

  const importedCount = graduationScopeIds.length;
  const hasImported = importedCount > 0;
  const selectedTotal = useMemo(
    () =>
      majors
        .filter((major) => selectedMajorKeys.includes(major.key))
        .reduce((sum, major) => sum + major.total, 0),
    [majors, selectedMajorKeys],
  );
  const selectedAiTotal = useMemo(
    () =>
      majors
        .filter((major) => selectedMajorKeys.includes(major.key))
        .reduce((sum, major) => sum + major.eligible, 0),
    [majors, selectedMajorKeys],
  );
  const selectedCutoutOnlyTotal = Math.max(
    0,
    (apiPreparable ?? 0) - selectedAiTotal,
  );
  const importedAiCount = graduationScopeIds.length;
  const importedCutoutOnlyCount = Math.max(0, importedCount - importedAiCount);

  const activeStep: StepKey = !hasImported
    ? "source"
    : !gownSaved
      ? "gown"
      : "run";

  const stepClass = (key: StepKey, done: boolean, locked = false) =>
    [
      "tryon-flow-step",
      activeStep === key ? "is-current" : "",
      done ? "is-done" : "",
      locked ? "is-locked" : "",
    ]
      .filter(Boolean)
      .join(" ");

  const loadCatalog = async (periodId = selectedPeriodId) => {
    if (!campaign?.id) return;
    try {
      setError("");
      const result = await api.listExternalStudents(campaign.id, {
        page: 1,
        pageSize: 1,
        eligibleOnly: false,
        periodId,
      });
      setMajors(result.majors.filter((major) => major.total > 0));
      setPeriods(result.periods ?? []);
      setApiEligible(result.summary.canEditPhoto);
      setApiPreparable(result.summary.canPreparePhoto);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Không tải được danh sách sinh viên từ API.",
      );
    }
  };

  const loadTemplateState = async () => {
    if (!campaign?.id) return;
    try {
      const templates = await api.listTemplates(campaign.id);
      setGownSaved(Boolean(templates.graduation));
    } catch {
      // Không chặn luồng nếu API mẫu tạm lỗi.
    }
  };

  useEffect(() => {
    if (!campaign?.id) return;
    void loadCatalog();
    void loadTemplateState();
  }, [campaign?.id]);

  useEffect(() => {
    if (campaign?.id || restoringWorkspace) return;
    void api.listCampaigns().then((campaigns) => setLatestCampaign(campaigns[0])).catch(() => {
      setLatestCampaign(undefined);
    });
  }, [campaign?.id, restoringWorkspace]);

  const run = async (work: () => Promise<string>) => {
    try {
      setBusy(true);
      setError("");
      setMessage(await work());
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Thao tác không thành công.",
      );
    } finally {
      setBusy(false);
    }
  };

  const toggleMajor = (key: string) => {
    setSelectedMajorKeys(
      selectedMajorKeys.includes(key)
        ? selectedMajorKeys.filter((item) => item !== key)
        : [...selectedMajorKeys, key],
    );
  };

  const importSources = () =>
    void run(async () => {
      const result = await api.importExternalStudents(campaign!.id!, {
        majors: selectedMajorKeys,
        limit: allStudents ? undefined : Number(limit),
        periodId: selectedPeriodId || undefined,
      });
      setStudents(result.students);
      setGraduationScopeIds(result.aiStudentIds);
      return `Đã nhập ${result.count.toLocaleString("vi-VN")} sinh viên và ${result.photos.downloaded.toLocaleString("vi-VN")} ảnh nguồn.`;
    });

  const saveGown = () =>
    void run(async () => {
      await api.uploadTemplate(campaign!.id!, "graduation", gown!);
      setGownSaved(true);
      return "Đã lưu mẫu lễ phục. Có thể chạy tạo ảnh.";
    });

  const startGeneration = () =>
    void run(async () => {
      const prepared = await api.prepareGraduationOutfits(
        campaign!.id!,
        graduationScopeIds,
      );
      for (const id of prepared.batchIds) await api.startBatch(id);
      setQueuedJobs(prepared.jobs ?? 0);
      return prepared.jobs
        ? `Đã đưa ${prepared.jobs.toLocaleString("vi-VN")} ảnh vào hàng đợi. Theo dõi tiến độ ở trang Duyệt ảnh lễ phục.`
        : "Các ảnh lễ phục đã được chuẩn bị từ trước. Xem tiến độ ở trang Duyệt.";
      });

  const openLatestCampaign = async () => {
    if (!latestCampaign?.id) return;
    try {
      setOpeningLatestCampaign(true);
      setError("");
      const [detail, nextStudents, nextBatches] = await Promise.all([
        api.getCampaign(latestCampaign.id),
        api.listAllStudents(latestCampaign.id),
        api.listOutfitBatches(latestCampaign.id),
      ]);
      openCampaign(detail, nextStudents, nextBatches, 0);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể mở lại đợt gần nhất.");
    } finally {
      setOpeningLatestCampaign(false);
    }
  };

  if (restoringWorkspace) {
    return (
      <section className="page-surface">
        <div className="dashboard-loading"><span className="loading-dot" />Đang kiểm tra đợt làm việc gần nhất…</div>
      </section>
    );
  }

  if (!campaign?.id) {
    return (
      <section className="page-surface">
        <PageHeader
          eyebrow="GHÉP LỄ PHỤC"
          title="Chưa có đợt ghép lễ phục"
          description="Tạo một đợt để ảnh nguồn, lô tạo, hàng duyệt và Excel được quản lý riêng."
        />
        <div className="empty-state">
          <Shirt size={40} />
          <h2>Bắt đầu luồng lễ phục</h2>
          <p>Không cần banner mẫu hoặc mẫu bằng tốt nghiệp.</p>
          <MaterialButton
            className="primary-button"
            onClick={() => navigate("/campaign")}
          >
            Tạo đợt ghép lễ phục →
          </MaterialButton>
          {latestCampaign && (
            <div className="tryon-restore-campaign">
              <span>
                Đợt gần nhất: <strong>{latestCampaign.name}</strong> · {latestCampaign.stats.students.toLocaleString("vi-VN")} sinh viên
              </span>
              <MaterialButton
                className="secondary-button"
                disabled={openingLatestCampaign}
                onClick={() => void openLatestCampaign()}
              >
                {openingLatestCampaign ? "Đang mở…" : "Mở lại đợt này"}
              </MaterialButton>
            </div>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="page-surface graduation-tryon-page">
      <PageHeader
        eyebrow="COMPOSER · API SINH VIÊN"
        title="Ghép lễ phục"
        description="Ba bước: nhập nguồn, lưu mẫu, chạy tạo. Tiến độ lô xem ở trang Duyệt ảnh lễ phục."
        aside={
          <MaterialButton
            className="secondary-button"
            disabled={busy || restoringWorkspace}
            onClick={() => {
              startNewCampaign();
              navigate("/campaign");
            }}
          >
            Tạo đợt mới
          </MaterialButton>
        }
      />

      {(message || error) && (
        <div
          className={`tryon-feedback${error ? " is-error" : ""}`}
          role="status"
        >
          <span>{error || message}</span>
          <MaterialButton
            type="button"
            className="tryon-feedback-dismiss"
            onClick={() => {
              setMessage("");
              setError("");
            }}
          >
            Đóng
          </MaterialButton>
        </div>
      )}

      <div className="tryon-flow">
        <section className={stepClass("source", hasImported)}>
          <div className="tryon-rail" aria-hidden="true">
            <span className="tryon-dot">
              {hasImported ? <Check size={15} /> : "1"}
            </span>
          </div>
          <div className="tryon-step-body">
            <header className="tryon-step-heading">
              <div>
                <h2>Nguồn sinh viên</h2>
                <p>
                  Chọn ngành rồi nhập ảnh đăng ký — chỉ hồ sơ đủ điều kiện mới
                  hiện.
                </p>
              </div>
              {hasImported ? (
                <span className="tryon-chip done">
                  Đã nhập {importedCount.toLocaleString("vi-VN")}
                </span>
              ) : (
                <MaterialButton
                  className="icon-text-button"
                  onClick={() => void loadCatalog()}
                  disabled={busy}
                >
                  <RefreshCw size={15} /> Làm mới API
                </MaterialButton>
              )}
            </header>

            <div className="tryon-ai-scope" role="note">
              <span>
                <strong>{selectedAiTotal.toLocaleString("vi-VN")}</strong>
                <small>ảnh ghép lễ phục bằng AI</small>
              </span>
              <span>
                <strong>{selectedCutoutOnlyTotal.toLocaleString("vi-VN")}</strong>
                <small>ảnh chỉ tách nền tại Studio</small>
              </span>
              <p>
                Nạp ảnh sẽ khởi động hai luồng song song: AI chỉ xử lý ảnh được
                phép chỉnh sửa; ảnh còn lại được tách nền độc lập.
              </p>
            </div>

            <p className="tryon-inline-stats">
              <strong>{apiEligible?.toLocaleString("vi-VN") ?? "—"}</strong> đủ
              điều kiện
              <i aria-hidden="true">·</i>
              <strong>{selectedTotal.toLocaleString("vi-VN")}</strong> đang chọn
            </p>

            {periods && periods.length > 0 && (
              <div className="tryon-periods" aria-label="Lọc theo đợt đăng ký">
                <span className="tryon-periods-label">
                  <Calendar size={14} /> Đợt đăng ký:
                </span>
                <div className="tryon-period-pills">
                  <button
                    type="button"
                    className={`tryon-period-pill ${selectedPeriodId === "" ? "is-active" : ""}`}
                    onClick={() => {
                      setSelectedPeriodId("");
                      void loadCatalog("");
                    }}
                    disabled={busy}
                  >
                    Tất cả đợt
                  </button>
                  {periods.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`tryon-period-pill ${selectedPeriodId === p.id ? "is-active" : ""}`}
                      onClick={() => {
                        setSelectedPeriodId(p.id);
                        void loadCatalog(p.id);
                      }}
                      disabled={busy}
                    >
                      {p.name} ({p.count.toLocaleString("vi-VN")})
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="major-picker" aria-label="Chọn ngành sinh viên">
              {majors.map((major) => (
                <MaterialButton
                  type="button"
                  key={major.key}
                  variant={selectedMajorKeys.includes(major.key) ? "tonal" : "outlined"}
                  className={
                    selectedMajorKeys.includes(major.key) ? "selected" : ""
                  }
                  onClick={() => toggleMajor(major.key)}
                  disabled={busy}
                >
                  <span>{major.label}</span>
                  <b>{major.eligible.toLocaleString("vi-VN")}/{major.total.toLocaleString("vi-VN")}</b>
                </MaterialButton>
              ))}
            </div>

            <div className="tryon-import-controls">
              <label>
                <input
                  type="checkbox"
                  checked={allStudents}
                  disabled={busy}
                  onChange={(event) => setAllStudents(event.target.checked)}
                />{" "}
                Nhập hết ngành đã chọn
              </label>
              <label>
                Chỉ thử nghiệm
                <input
                  type="number"
                  min={1}
                  placeholder="VD: 10"
                  value={limit}
                  disabled={allStudents || busy}
                  onChange={(event) => setLimit(event.target.value)}
                />
              </label>
              <MaterialButton
                className="primary-button"
                disabled={
                  busy || !selectedMajorKeys.length || (!allStudents && !limit)
                }
                onClick={importSources}
              >
                <Download size={17} />{" "}
                {hasImported ? "Nhập lại ảnh nguồn" : "Nhập ảnh nguồn"}
              </MaterialButton>
            </div>
          </div>
        </section>

        <section className={stepClass("gown", gownSaved, !hasImported)}>
          <div className="tryon-rail" aria-hidden="true">
            <span className="tryon-dot">
              {gownSaved ? <Check size={15} /> : "2"}
            </span>
          </div>
          <div className="tryon-step-body">
            <header className="tryon-step-heading">
              <div>
                <h2>Mẫu lễ phục</h2>
                <p>
                  Một ảnh trang phục phẳng, rõ — hệ thống chỉ lấy kiểu dáng,
                  màu và chất liệu.
                </p>
              </div>
              {gownSaved && <span className="tryon-chip done">Đã lưu mẫu</span>}
            </header>

            <div
              className={`gown-upload-zone${gown || gownSaved ? " has-file" : ""}`}
            >
              <input
                id="graduation-template-input"
                className="visually-hidden-file-input"
                type="file"
                accept="image/*"
                disabled={!hasImported || busy}
                onChange={(event) => setGown(event.target.files?.[0] ?? null)}
              />
              <label
                htmlFor="graduation-template-input"
                className="gown-upload-trigger"
              >
                <span className="gown-upload-icon">
                  {gown || gownSaved ? (
                    <Check size={23} />
                  ) : (
                    <FileImage size={23} />
                  )}
                </span>
                <span>
                  <strong>
                    {gown
                      ? "Đã chọn ảnh mới"
                      : gownSaved
                        ? "Đã có mẫu trên máy chủ"
                        : "Chọn ảnh lễ phục"}
                  </strong>
                  <small>PNG, JPG hoặc WEBP · ảnh chụp phẳng, rõ trang phục</small>
                </span>
                <span className="gown-browse">Duyệt tệp</span>
              </label>
              <div className="gown-file-status">
                <span>
                  {gown
                    ? gown.name
                    : gownSaved
                      ? "Mẫu hiện tại đã sẵn sàng"
                      : "Chưa có tệp nào được chọn"}
                </span>
                {gown && (
                  <b>{Math.ceil(gown.size / 1024).toLocaleString("vi-VN")} KB</b>
                )}
              </div>
              <MaterialButton
                className="primary-button"
                disabled={busy || !gown || !hasImported}
                onClick={saveGown}
              >
                <Upload size={17} />{" "}
                {gownSaved ? "Cập nhật mẫu" : "Lưu mẫu lễ phục"}
              </MaterialButton>
            </div>
          </div>
        </section>

        <section
          className={stepClass("run", queuedJobs > 0, !hasImported || !gownSaved)}
        >
          <div className="tryon-rail" aria-hidden="true">
            <span className="tryon-dot">
              {queuedJobs > 0 ? <Check size={15} /> : "3"}
            </span>
          </div>
          <div className="tryon-step-body">
            <header className="tryon-step-heading">
              <div>
                <h2>Chạy tạo ảnh</h2>
                <p>
                  {hasImported && gownSaved
                    ? `Sẵn sàng tạo cho ${importedCount.toLocaleString("vi-VN")} sinh viên.`
                    : "Hoàn tất bước 1 và 2 trước khi chạy."}
                </p>
              </div>
            </header>
            {hasImported && (
              <div className="tryon-parallel-status" role="status">
                <span>
                  <strong>{importedAiCount.toLocaleString("vi-VN")}</strong> ảnh chờ ghép
                  lễ phục bằng AI
                </span>
                <span aria-hidden="true">+</span>
                <span>
                  <strong>{importedCutoutOnlyCount.toLocaleString("vi-VN")}</strong> ảnh tách
                  nền độc lập tại Studio
                </span>
              </div>
            )}
            <div className="tryon-run-actions">
              <MaterialButton
                className="primary-button"
                disabled={busy || !hasImported || !gownSaved}
                onClick={startGeneration}
              >
                <Play size={17} /> Chạy tạo ảnh
              </MaterialButton>
              <Link className="secondary-button" to="/review">
                Xem tiến độ & duyệt →
              </Link>
            </div>
          </div>
        </section>
      </div>
    </section>
  );
}
