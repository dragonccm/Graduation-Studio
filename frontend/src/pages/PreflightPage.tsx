import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { PageHeader } from "../components/PageHeader";
import { PreflightSummary } from "../features/preflight/PreflightSummary";
import { useWorkflow } from "../features/workflow/WorkflowProvider";
import { MAX_STUDENTS_PER_BATCH } from "../features/workflow/constants";
import { api, type OutfitOverview } from "../services/apiClient";

export function PreflightPage() {
  const { campaign, setBatches } = useWorkflow();
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [overview, setOverview] = useState<OutfitOverview | null>(null);

  useEffect(() => {
    if (!campaign?.id) return;
    api
      .outfitOverview(campaign.id)
      .then(setOverview)
      .catch(() => undefined);
  }, [campaign?.id]);

  const totalCount = overview?.total ?? 0;
  const validCount = overview?.directReady ?? 0;
  const missingPhotoCount = overview?.directNoPhoto ?? 0;

  const prepareBatches = async () => {
    if (!campaign?.id) {
      setError("Không tìm thấy đợt tốt nghiệp đã lưu.");
      return;
    }
    try {
      setSaving(true);
      setError("");
      setBatches(await api.prepareBatches(campaign.id));
      navigate("/batches");
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Không chia được lô tạo ảnh.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="page-surface">
      <PageHeader
        eyebrow="BƯỚC 4"
        title="Kiểm tra trước khi tạo banner"
        description="Mỗi hồ sơ chỉ cần một ảnh gốc. Hệ thống sẽ ghép trực tiếp khuôn mặt, mẫu lễ phục, mẫu blouse và mẫu banner trong một lần tạo."
        aside={
          <span className="page-chip">
            {totalCount.toLocaleString("vi-VN")} hồ sơ trong đợt
          </span>
        }
      />
      <PreflightSummary total={totalCount} valid={validCount} />
      {missingPhotoCount > 0 && (
        <div className="progress-notice" role="status">
          Còn {missingPhotoCount.toLocaleString("vi-VN")} hồ sơ chưa có ảnh gốc nên chưa thể tạo banner. Hãy
          tải ảnh ở bước{" "}
          <button className="link-button" onClick={() => navigate("/outfits")}>
            Chuẩn bị ảnh nguồn
          </button>{" "}
          rồi quay lại đây. Việc gắn nhãn loại áo không còn là điều kiện bắt buộc.
        </div>
      )}
      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}
      <footer className="form-actions">
        <button className="secondary-button" onClick={() => navigate("/outfits")}>
          ← Về bước Chuẩn bị ảnh nguồn
        </button>
        <div className="action-note">
          <span>
            {validCount.toLocaleString("vi-VN")} hồ sơ sẽ được chia thành{" "}
            {Math.ceil(validCount / MAX_STUDENTS_PER_BATCH).toLocaleString(
              "vi-VN",
            )}{" "}
            lô
          </span>
          <button
            className="primary-button"
            disabled={!validCount || saving}
            onClick={prepareBatches}
          >
            {saving ? "Đang tạo lô trên máy chủ..." : "Chia lô để tạo banner →"}
          </button>
        </div>
      </footer>
    </section>
  );
}
