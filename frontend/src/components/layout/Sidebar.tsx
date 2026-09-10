import {
  CheckCircle2,
  Database,
  FileDown,
  Images,
  LayoutDashboard,
  Scissors,
  Shirt,
  UserCog,
  KeyRound,
  ScanLine,
  SlidersHorizontal,
  Shield,
} from "lucide-react";
import { NavLink } from "react-router-dom";
import { useWorkflow } from "../../features/workflow/WorkflowProvider";
import { useAuth } from "../../features/auth/AuthProvider";

export function Sidebar() {
  const { campaign } = useWorkflow();
  const { user } = useAuth();
  const canOperate = user?.role === "ADMIN" || user?.role === "OPERATOR";
  const initials = user?.name.split(/\s+/).slice(-2).map((part) => part[0]).join("").toUpperCase() ?? "";

  const systemItems = [
    { to: "/", label: "Tổng quan", icon: LayoutDashboard, visible: true, end: true },
    { to: "/student-lookup", label: "Tra cứu sinh viên API", icon: Database, visible: true },
    { to: "/led-repair", label: "Khử sọc LED", icon: ScanLine, visible: canOperate },
    { to: "/export", label: "Xuất & đưa ảnh lên API", icon: FileDown, visible: canOperate },
  ];

  const workflowItems = [
    { to: "/graduation-tryon", label: "Composer lễ phục", icon: Shirt, visible: canOperate },
    { to: "/review", label: "Duyệt ghép lễ phục", icon: Images, visible: Boolean(campaign) && (canOperate || user?.role === "REVIEWER") },
    { to: "/cutout-review", label: "Duyệt tách nền", icon: Scissors, visible: Boolean(campaign) && (canOperate || user?.role === "REVIEWER") },
  ];

  const accountItems = [
    { to: "/accounts", label: "Quản lý tài khoản", icon: UserCog, visible: user?.role === "ADMIN" },
    { to: "/profile", label: "Mật khẩu cá nhân", icon: KeyRound, visible: true },
  ];

  return (
    <aside className="sidebar">
      <div className="sidebar-group">
        <div className="sidebar-group-label">
          <SlidersHorizontal size={14} /> Hệ thống chung
        </div>
        <nav className="sidebar-nav">
          {systemItems.filter((i) => i.visible).map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`}
            >
              <Icon size={18} strokeWidth={1.8} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="sidebar-divider" />

      <div className="sidebar-group">
        <div className="sidebar-group-label">
          <CheckCircle2 size={14} /> Luồng ghép lễ phục
        </div>
        <nav className="sidebar-nav">
          {workflowItems.filter((i) => i.visible).map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`}
            >
              <Icon size={18} strokeWidth={1.8} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="sidebar-divider" />

      <div className="sidebar-group">
        <div className="sidebar-group-label">
          <Shield size={14} /> Tài khoản & Cài đặt
        </div>
        <nav className="sidebar-nav">
          {accountItems.filter((i) => i.visible).map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`}
            >
              <Icon size={18} strokeWidth={1.8} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      </div>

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
