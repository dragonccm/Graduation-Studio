import { LogOut } from "lucide-react";
import { useAuth } from "../../features/auth/AuthProvider";
import logo from "../../assets/logo.jpg";

export function Topbar() {
  const { user, logout, authEnabled } = useAuth();
  return (
    <header className="topbar">
      <div className="product-brand" style={{ display: "flex", alignItems: "center" }}>
        <img 
          src={logo} 
          alt="Graduation Studio Logo" 
          style={{ 
            height: "28px", 
            width: "28px", 
            borderRadius: "6px", 
            objectFit: "cover",
            marginRight: "8px" 
          }} 
        />
        <strong>Graduation Studio</strong>
      </div>
      <div className="topbar-actions">
        <div className="topbar-user"><span className="avatar" aria-hidden="true">{user?.name.slice(0, 1).toUpperCase()}</span><div><strong>{user?.name}</strong><span>{user?.role === "ADMIN" ? "Quản trị viên" : user?.role === "OPERATOR" ? "Vận hành" : "Người duyệt"}</span></div></div>
        {authEnabled && <button className="logout-button" onClick={logout} title="Đăng xuất"><LogOut size={18} /></button>}
      </div>
    </header>
  );
}

