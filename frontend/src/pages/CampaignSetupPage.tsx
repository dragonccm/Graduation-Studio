import { useSearchParams } from "react-router-dom";
import { PageHeader } from "../components/PageHeader";
import { CampaignForm } from "../features/campaign/CampaignForm";

export function CampaignSetupPage() {
  const [searchParams] = useSearchParams();
  const workflow = searchParams.get("workflow") === "graduation" ? "graduation" : "banner";
  return (
    <section className="page-surface">
      <PageHeader
        eyebrow={workflow === "graduation" ? "GHÉP LỄ PHỤC · KHỞI TẠO" : "BƯỚC 1"}
        title={workflow === "graduation" ? "Tạo đợt ghép lễ phục" : "Tạo đợt mới"}
        description={workflow === "graduation" ? "Đợt này tách riêng khỏi banner. Chỉ cần đặt tên; ảnh lễ phục được tải ở bước kế tiếp." : "Đặt tên đợt và chọn ba ảnh mẫu. Hệ thống dùng cấu hình tạo ảnh chuẩn cho toàn bộ đợt."}
      />
      <CampaignForm workflow={workflow} />
    </section>
  );
}
