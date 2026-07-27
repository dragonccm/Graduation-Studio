import {
  CheckCircle2,
  FileDown,
  Images,
  LayoutDashboard,
  ListChecks,
  PlayCircle,
  Settings2,
  Shirt,
  Users,
  UserCog,
  KeyRound,
} from "lucide-react";
import { NavLink, useNavigate } from "react-router-dom";
import { useWorkflow } from "../../features/workflow/WorkflowProvider";
import { useAuth } from "../../features/auth/AuthProvider";

export function Sidebar() {
  const { campaign, students, batches, activeWorkspace, workspaceCampaigns, openWorkspace, restoringWorkspace } = useWorkflow();
  const navigate = useNavigate();
  const { user } = useAuth();
  const canOperate = user?.role === "ADMIN" || user?.role === "OPERATOR";
  const initials = user?.name.split(/\s+/).slice(-2).map((part) => part[0]).join("").toUpperCase() ?? "";
  const items = [
    { to: "/", label: "Tổng quan", icon: LayoutDashboard, visible: true, end: true, workspace: "global" },
    { to: "/campaign", label: campaign ? "Cấu hình đợt" : "Tạo đợt mới", icon: Settings2, visible: canOperate, workspace: "banner" },
    {
      to: "/students",
      label: "Nhập sinh viên",
      icon: Users,
      visible: canOperate && Boolean(campaign),
      workspace: "banner",
    },
    {
      to: "/outfits",
      label: "Chuẩn bị ảnh",
      icon: Shirt,
      // Trang tự tải dữ liệu từ server, chỉ cần có sinh viên trong đợt.
      visible: canOperate && students.length > 0,
      workspace: "banner",
    },
    { to: "/graduation-tryon", label: "Composer lễ phục", icon: Shirt, visible: canOperate, workspace: "graduation" },
    {
      to: "/preflight",
      label: "Kiểm tra dữ liệu",
      icon: ListChecks,
      visible: canOperate && students.length > 0,
      workspace: "banner",
    },
    {
      to: "/batches",
      label: "Chia lô tạo ảnh",
      icon: PlayCircle,
      visible: canOperate && (students.length > 0 || batches.length > 0),
      workspace: "banner",
    },
    {
      to: "/review",
      label: "Duyệt ảnh",
      icon: Images,
      // Luôn cho phép mở hàng duyệt khi đã vào một đợt: đây là bước ngay sau tạo ảnh.
      visible: Boolean(campaign) && (canOperate || user?.role === "REVIEWER"),
      workspace: "banner",
    },
    { to: "/review?kind=outfit", label: "Duyệt lễ phục", icon: Images, visible: canOperate && Boolean(campaign), workspace: "graduation" },
    // Trang chung: xuất gói, đẩy ảnh đã duyệt và đẩy gói local lên API. Không
    // gắn riêng banner hay lễ phục — luôn hiện để thao tác "đưa lên API" nằm
    // một chỗ cố định, không phải lách qua workspace nào.
    { to: "/export", label: "Xuất & đưa ảnh lên API", icon: FileDown, visible: canOperate, workspace: "global" },
    { to: "/accounts", label: "Tài khoản", icon: UserCog, visible: user?.role === "ADMIN", workspace: "global" },
    { to: "/profile", label: "Mật khẩu của tôi", icon: KeyRound, visible: true, workspace: "global" },
  ];
  const switchWorkspace = async (kind: "banner" | "graduation") => {
    const restored = await openWorkspace(kind);
    navigate(restored ? (kind === "graduation" ? "/graduation-tryon" : "/") : kind === "graduation" ? "/campaign?workflow=graduation" : "/campaign");
  };
  return (
    <aside className="sidebar">
      <div className="workflow-label"><CheckCircle2 size={16} /> Không gian làm việc</div>
      <div className="workspace-switcher" aria-label="Chọn luồng xử lý">
        <button className={activeWorkspace === "banner" ? "active" : ""} disabled={restoringWorkspace} onClick={() => void switchWorkspace("banner")}><Images size={16}/><span>Banner</span><small>{workspaceCampaigns.banner?.name ?? "Chưa chọn đợt"}</small></button>
        <button className={activeWorkspace === "graduation" ? "active" : ""} disabled={restoringWorkspace} onClick={() => void switchWorkspace("graduation")}><Shirt size={16}/><span>Lễ phục</span><small>{workspaceCampaigns.graduation?.name ?? "Chưa chọn đợt"}</small></button>
      </div>
      <div className="workflow-label workflow-nav-label">{activeWorkspace === "graduation" ? "LUỒNG GHÉP LỄ PHỤC" : "QUY TRÌNH BANNER"}</div>
      <nav>
        {items
          .filter((item) => item.visible && (item.workspace === "global" || item.workspace === activeWorkspace))
          .map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `nav-item ${isActive ? "active" : ""}`
              }
            >
              <Icon size={19} strokeWidth={1.8} />
              <span>{label}</span>
            </NavLink>
          ))}
      </nav>
      <div className="sidebar-foot">
        <span className="avatar small">{initials}</span>
        <div>
          <strong>{user?.name}</strong>
          <span>{user?.role === "ADMIN" ? "Quản trị viên" : user?.role === "OPERATOR" ? "Vận hành" : "Người duyệt"}</span>
        </div>
      </div>
    </aside>
  );
}
