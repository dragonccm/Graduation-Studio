import { PageHeader } from "../components/PageHeader";
import { CampaignForm } from "../features/campaign/CampaignForm";

export function CampaignSetupPage() {
  return (
    <section className="page-surface">
      <PageHeader
        eyebrow="GHÉP ÁO LỄ PHỤC · KHỞI TẠO"
        title="Tạo đợt ghép áo tốt nghiệp"
        description="Đặt tên đợt. Ảnh mẫu lễ phục sẽ nạp ở bước Composer."
      />
      <CampaignForm />
    </section>
  );
}
