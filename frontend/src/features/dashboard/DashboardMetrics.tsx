import { CircleCheckBig, Images, Layers3, Users } from "lucide-react";
import type { CampaignSummary } from "../../services/apiClient";

export function DashboardMetrics({ campaigns }: { campaigns: CampaignSummary[] }) {
  const totals = campaigns.reduce(
    (result, campaign) => ({
      students: result.students + campaign.stats.students,
      jobs: result.jobs + campaign.stats.jobs,
      approved: result.approved + campaign.stats.approved,
    }),
    { students: 0, jobs: 0, approved: 0 },
  );
  const metrics = [
    { label: "Đợt đang quản lý", value: campaigns.length, icon: Layers3 },
    { label: "Sinh viên đã nhập", value: totals.students, icon: Users },
    { label: "Ảnh đã đưa vào hệ thống", value: totals.jobs, icon: Images },
    { label: "Ảnh đã duyệt", value: totals.approved, icon: CircleCheckBig },
  ];
  return (
    <div className="dashboard-metrics" aria-label="Số liệu tổng quan">
      {metrics.map(({ label, value, icon: Icon }) => (
        <article key={label} className="dashboard-metric">
          <div className="metric-icon" aria-hidden="true"><Icon size={19} /></div>
          <div>
            <strong>{value.toLocaleString("vi-VN")}</strong>
            <span>{label}</span>
          </div>
        </article>
      ))}
    </div>
  );
}
