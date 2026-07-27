import { PageHeader } from "../components/PageHeader";
import { StudentImportPanel } from "../features/students/StudentImportPanel";
import { useWorkflow } from "../features/workflow/WorkflowProvider";

export function StudentImportPage() {
  const { students } = useWorkflow();
  return (
    <section className="page-surface">
      <PageHeader
        eyebrow="BƯỚC 2"
        title="Chọn ngành từ dữ liệu sinh viên"
        description="Dữ liệu được tải theo trang để xem mượt. Chọn ngành cần xử lý, sau đó chuyển sang chuẩn hoá và gắn nhãn ảnh."
        aside={
          <span className="page-chip">
            {students.length.toLocaleString("vi-VN")} sinh viên
          </span>
        }
      />
      <StudentImportPanel />
    </section>
  );
}
