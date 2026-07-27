import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { PageHeader } from "../components/PageHeader";
import { CampaignList, type CampaignDestination } from "../features/dashboard/CampaignList";
import { DashboardMetrics } from "../features/dashboard/DashboardMetrics";
import { useWorkflow } from "../features/workflow/WorkflowProvider";
import { api, type CampaignSummary } from "../services/apiClient";
import { useAuth } from "../features/auth/AuthProvider";

export function DashboardPage() {
  const [campaigns, setCampaigns] = useState<CampaignSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [openingId, setOpeningId] = useState("");
  const [error, setError] = useState("");
  const { campaign: activeCampaign, openCampaign, startNewCampaign } = useWorkflow();
  const { user } = useAuth();
  const canOperate = user?.role === "ADMIN" || user?.role === "OPERATOR";
  const navigate = useNavigate();

  useEffect(() => {
    api.listCampaigns()
      .then(setCampaigns)
      .catch((reason) => setError(reason instanceof Error ? reason.message : "Không tải được danh sách đợt tốt nghiệp."))
      .finally(() => setLoading(false));
  }, []);

  const createCampaign = () => {
    startNewCampaign();
    navigate("/campaign");
  };
  const selectCampaign = async (campaign: CampaignSummary, destination: CampaignDestination) => {
    try {
      setOpeningId(campaign.id);
      setError("");
      const [detail, students, bannerBatches, outfitBatches] = await Promise.all([
        api.getCampaign(campaign.id),
        campaign.stats.students ? api.listAllStudents(campaign.id) : Promise.resolve([]),
        campaign.stats.batches ? api.listBatches(campaign.id) : Promise.resolve([]),
        campaign.stats.batches ? api.listOutfitBatches(campaign.id) : Promise.resolve([]),
      ]);
      // Đợt chỉ có lô ghép lễ phục thuộc luồng "Lễ phục". Mở nhầm vào workspace Banner
      // sẽ khiến trang "Chia lô" và "Duyệt ảnh" trống trơn vì chúng chỉ đọc dữ liệu banner.
      const isOutfit = outfitBatches.length > 0 && bannerBatches.length === 0;
      const workspace = isOutfit ? "graduation" : "banner";
      openCampaign(
        detail,
        students,
        isOutfit ? outfitBatches : bannerBatches,
        campaign.stats.approved,
        workspace,
      );
      if (user?.role === "REVIEWER")
        navigate(isOutfit ? "/review?kind=outfit" : "/review");
      else if (isOutfit)
        navigate(campaign.stats.reviewReady > 0 ? "/review?kind=outfit" : "/graduation-tryon");
      else navigate(destination.path);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không mở được đợt tốt nghiệp này.");
    } finally {
      setOpeningId("");
    }
  };
  const deleteCampaign = async (campaign: CampaignSummary) => {
    if (!window.confirm(`Xóa đợt “${campaign.name}”? Toàn bộ sinh viên, ảnh và kết quả của đợt này sẽ bị xóa vĩnh viễn.`)) return;
    try {
      setOpeningId(campaign.id);
      setError("");
      await api.deleteCampaign(campaign.id);
      setCampaigns((items) => items.filter((item) => item.id !== campaign.id));
      if (activeCampaign?.id === campaign.id) startNewCampaign();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không xóa được đợt tốt nghiệp.");
    } finally {
      setOpeningId("");
    }
  };

  return (
    <section className="page-surface dashboard-page">
      <PageHeader
        eyebrow="TỔNG QUAN VẬN HÀNH"
        title="Tiếp tục đúng việc đang dở"
        description="Mỗi đợt hiển thị số sinh viên, tiến độ tạo ảnh và việc cần làm tiếp theo. Chọn một đợt để đi thẳng vào bước đó."
        aside={canOperate ? <button className="primary-button compact-button" onClick={createCampaign}><Plus size={18} />Tạo đợt mới</button> : undefined}
      />
      {error && <div className="inline-error" role="alert">{error}</div>}
      {loading ? <div className="dashboard-loading"><span className="loading-dot" />Đang tải dữ liệu vận hành...</div> : <>
        <DashboardMetrics campaigns={campaigns} />
        <div className="dashboard-section-heading"><div><strong>Các đợt tốt nghiệp</strong><span>Sắp xếp theo thời gian cập nhật gần nhất</span></div></div>
        <CampaignList campaigns={campaigns} openingId={openingId} onOpen={selectCampaign} onDelete={deleteCampaign} canDelete={user?.role === "ADMIN"} />
      </>}
    </section>
  );
}
