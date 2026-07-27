import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Download, Tags } from "lucide-react";
import { useWorkflow } from "../workflow/WorkflowProvider";
import { MajorSelector } from "./MajorSelector";
import { ExternalStudentDataPanel } from "./ExternalStudentDataPanel";
import { api } from "../../services/apiClient";
import type {
  ExternalStudentSummary,
  MajorGroup,
} from "../../services/apiClient";

/**
 * Bước này cố ý không nhập hay tải ảnh về server. Người vận hành chỉ xem dữ
 * liệu nguồn theo trang và chốt phạm vi ngành; việc chọn N và chuẩn hoá ảnh
 * thuộc về bước sau, để không tạo dữ liệu trước khi phạm vi được xác nhận.
 */
export function StudentImportPanel() {
  const { campaign, students, selectedMajorKeys, setSelectedMajorKeys } =
    useWorkflow();
  const [summary, setSummary] = useState<ExternalStudentSummary | null>(null);
  const [majors, setMajors] = useState<MajorGroup[]>([]);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const navigate = useNavigate();
  const selected = new Set(selectedMajorKeys);
  const eligibleInMajors = majors
    .filter((major) => selected.has(major.key))
    .reduce((sum, major) => sum + major.eligible, 0);

  const receiveSource = (next: {
    summary: ExternalStudentSummary;
    majors: MajorGroup[];
  }) => {
    setSummary(next.summary);
    setMajors(next.majors);
    // Chỉ gợi ý lần đầu. Những lần tải lại/sang trang không được ghi đè lựa
    // chọn mà người vận hành đã chủ động thay đổi.
    if (!selectedMajorKeys.length) {
      setSelectedMajorKeys(
        next.majors
          .filter((major) => major.suggested && major.eligible > 0)
          .map((major) => major.key),
      );
    }
  };

  const exportStandardizedData = async () => {
    if (!campaign?.id) return;
    try {
      setExporting(true);
      setExportError("");
      const result = await api.createStandardizedDataExport(campaign.id);
      const link = document.createElement("a");
      link.href = result.url;
      link.download = result.fileName;
      link.click();
    } catch (reason) {
      setExportError(
        reason instanceof Error ? reason.message : "Không xuất được dữ liệu đã chuẩn hóa.",
      );
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <section className="source-selection-card">
        <div className="source-selection-copy">
          <span className="source-selection-kicker">
            <Tags size={15} /> Phạm vi xử lý
          </span>
          <strong>1. Xem dữ liệu nguồn · 2. Chọn ngành · 3. Chuẩn hoá ảnh</strong>
          <p>
            Chưa có ảnh nào được tải về hoặc đưa vào hàng đợi ở bước này.
            Bạn chỉ đang xác định đúng nhóm sinh viên cần xử lý.
          </p>
        </div>
        {summary && (
          <span className="page-chip">
            {summary.total.toLocaleString("vi-VN")} hồ sơ nguồn
          </span>
        )}
      </section>

      <ExternalStudentDataPanel
        campaignId={campaign?.id}
        selectedMajorKeys={selectedMajorKeys}
        onLoaded={receiveSource}
      />
      {exportError && <div className="inline-error" role="alert">{exportError}</div>}

      {majors.length > 0 && (
        <>
          <MajorSelector
            majors={majors}
            selected={selected}
            disabled={false}
            onToggle={(key) => {
              const next = new Set(selectedMajorKeys);
              if (!next.delete(key)) next.add(key);
              setSelectedMajorKeys([...next]);
            }}
            onSelect={setSelectedMajorKeys}
          />
          <footer className="form-actions">
            <span className="action-note">
              {eligibleInMajors.toLocaleString("vi-VN")} sinh viên đủ điều kiện
              thuộc phạm vi đã chọn. Số lượng N sẽ chọn ở bước chuẩn hoá.
            </span>
            <button
              className="primary-button"
              disabled={!eligibleInMajors}
              onClick={() => navigate("/outfits")}
            >
              Chọn số lượng & tải ảnh <ArrowRight size={17} />
            </button>
          </footer>
        </>
      )}
      {students.length > 0 && (
        <div className="progress-notice" role="status">
          <div>
            Đợt này đã có {students.length.toLocaleString("vi-VN")} sinh viên được
            tải trước đó. Bạn vẫn có thể chọn thêm một nhóm ngành để xử lý tiếp.
          </div>
          <button
            type="button"
            className="secondary-button compact-button"
            disabled={exporting}
            onClick={() => void exportStandardizedData()}
          >
            <Download size={16} /> {exporting ? "Đang xuất..." : "Xuất dữ liệu đã chuẩn hóa"}
          </button>
        </div>
      )}
    </>
  );
}
