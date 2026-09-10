import { useWorkflow } from "../features/workflow/WorkflowProvider";
import { PageHeader } from "../components/PageHeader";
import { ExternalStudentDataPanel } from "../features/students/ExternalStudentDataPanel";
import { Database, Search } from "lucide-react";

export function StudentLookupPage() {
  const { campaign } = useWorkflow();

  return (
    <section className="page-surface student-lookup-page">
      <PageHeader
        eyebrow="HỆ THỐNG TRA CỨU"
        title="Tra cứu thông tin sinh viên từ API"
        description="Tra cứu trực tiếp hồ sơ sinh viên từ hệ thống đăng ký tốt nghiệp: tìm kiếm theo MSSV, họ tên, lớp, đợt đăng ký, xem phân loại giữ nguyên/sửa ảnh, tải ảnh gốc và xuất dữ liệu."
        aside={
          <div className="lookup-badge" style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 14px", borderRadius: 10, background: "var(--color-surface-container, #f0f4f9)", color: "var(--color-on-surface-variant, #444746)", fontSize: 13 }}>
            <Search size={16} />
            <span>Kết nối API dữ liệu thực</span>
          </div>
        }
      />

      <div style={{ marginTop: 20 }}>
        <ExternalStudentDataPanel
          campaignId={campaign?.id}
        />
      </div>
    </section>
  );
}
