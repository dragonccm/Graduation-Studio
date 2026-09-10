import { ArrowRight, CalendarDays, CircleAlert, LoaderCircle, Trash2 } from "lucide-react";
import type { CampaignSummary } from "../../services/apiClient";

export type CampaignDestination = {
  path: string;
  label: string;
  tone: "neutral" | "working" | "attention" | "success";
};

export function getCampaignDestination(campaign: CampaignSummary): CampaignDestination {
  const { stats } = campaign;
  if (stats.students === 0) return { path: "/graduation-tryon", label: "Chờ nhập sinh viên", tone: "neutral" };
  if (stats.batches === 0) return { path: "/graduation-tryon", label: "Chờ tạo ảnh lễ phục", tone: "neutral" };
  if (stats.processing > 0) return { path: "/graduation-tryon", label: "Đang tạo ảnh", tone: "working" };
  if (stats.reviewReady > 0) return { path: "/review", label: `${stats.reviewReady.toLocaleString("vi-VN")} ảnh chờ duyệt`, tone: "attention" };
  if (stats.failed > 0) return { path: "/graduation-tryon", label: `${stats.failed.toLocaleString("vi-VN")} ảnh bị lỗi`, tone: "attention" };
  if (stats.jobs > 0 && stats.approved === stats.jobs) return { path: "/export", label: "Sẵn sàng tải ảnh", tone: "success" };
  return { path: "/graduation-tryon", label: "Tiếp tục composer", tone: "neutral" };
}

export function CampaignList({
  campaigns,
  openingId,
  onOpen,
  onDelete,
  canDelete,
}: {
  campaigns: CampaignSummary[];
  openingId: string;
  onOpen: (campaign: CampaignSummary, destination: CampaignDestination) => void;
  onDelete: (campaign: CampaignSummary) => void;
  canDelete: boolean;
}) {
  if (!campaigns.length) {
    return (
      <div className="dashboard-empty">
        <CircleAlert size={24} />
        <div><strong>Chưa có đợt tốt nghiệp nào</strong><span>Tạo đợt đầu tiên để nhập danh sách sinh viên và ảnh nguồn.</span></div>
      </div>
    );
  }
  return (
    <div className="campaign-list">
      {campaigns.map((campaign) => {
        const destination = getCampaignDestination(campaign);
        const progress = campaign.stats.jobs
          ? Math.round((campaign.stats.approved / campaign.stats.jobs) * 100)
          : 0;
        return (
          <article className="campaign-row" key={campaign.id}>
            <div className="campaign-main">
              <div className="campaign-title-line">
                <strong>{campaign.name}</strong>
                <span className={`campaign-state ${destination.tone}`}>{destination.label}</span>
              </div>
              <span className="campaign-faculty">{campaign.faculty}</span>
              <div className="campaign-progress" aria-label={`${progress}% ảnh đã duyệt`}>
                <span style={{ width: `${progress}%` }} />
              </div>
            </div>
            <dl className="campaign-numbers">
              <div><dt>Sinh viên</dt><dd>{campaign.stats.students.toLocaleString("vi-VN")}</dd></div>
              <div><dt>Đã duyệt</dt><dd>{campaign.stats.approved.toLocaleString("vi-VN")}/{campaign.stats.jobs.toLocaleString("vi-VN")}</dd></div>
              <div><dt>Cập nhật</dt><dd><CalendarDays size={14} />{new Date(campaign.updatedAt).toLocaleDateString("vi-VN")}</dd></div>
            </dl>
            <div className="campaign-row-actions">
              <button
                className="campaign-open-button"
                disabled={openingId === campaign.id}
                onClick={() => onOpen(campaign, destination)}
              >
                {openingId === campaign.id ? <><LoaderCircle className="spin" size={17} />Đang mở...</> : <>Tiếp tục<ArrowRight size={17} /></>}
              </button>
              {canDelete && <button className="campaign-delete-button" aria-label={`Xóa ${campaign.name}`} onClick={() => onDelete(campaign)}><Trash2 size={16} /></button>}
            </div>
          </article>
        );
      })}
    </div>
  );
}
