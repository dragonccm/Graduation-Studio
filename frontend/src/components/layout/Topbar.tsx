import { useState } from "react";
import { LogOut, Pause, Loader2, AlertTriangle } from "lucide-react";
import { useAuth } from "../../features/auth/AuthProvider";
import { useWorkflow } from "../../features/workflow/WorkflowProvider";
import { api } from "../../services/apiClient";
import logo from "../../assets/logo.jpg";

export function Topbar() {
  const { user, logout, authEnabled } = useAuth();
  const { campaign, batches, setBatches } = useWorkflow();
  const [pausing, setPausing] = useState(false);

  const activeBatches = batches.filter((b) => ["queued", "processing"].includes(b.status));
  const pausedBatches = batches.filter((b) => b.status === "paused");

  const pauseAll = async () => {
    if (!campaign?.id || !activeBatches.length) return;
    try {
      setPausing(true);
      for (const b of activeBatches) {
        await api.pauseBatch(b.id);
      }
      setBatches(await api.listOutfitBatches(campaign.id));
    } catch {
      // Ignore transient errors
    } finally {
      setPausing(false);
    }
  };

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

      <div className="topbar-middle">
        {activeBatches.length > 0 && (
          <div className="topbar-live-status working" title="Hệ thống đang tiến hành xử lý các lô tạo ảnh">
            <Loader2 className="spin" size={14} />
            <span>Đang tạo {activeBatches.length} lô</span>
            <button
              className="topbar-pause-btn"
              disabled={pausing}
              onClick={() => void pauseAll()}
              title="Tạm dừng tất cả các lô đang chạy"
            >
              <Pause size={13} /> {pausing ? "Đang dừng..." : "Dừng ngay"}
            </button>
          </div>
        )}

        {activeBatches.length === 0 && pausedBatches.length > 0 && (
          <div className="topbar-live-status paused" title="Tất cả các lô tạo ảnh đang ở trạng thái tạm dừng">
            <AlertTriangle size={14} />
            <span>Đã dừng {pausedBatches.length} lô</span>
          </div>
        )}
      </div>

      <div className="topbar-actions">
        <div className="topbar-user">
          <span className="avatar" aria-hidden="true">{user?.name.slice(0, 1).toUpperCase()}</span>
          <div>
            <strong>{user?.name}</strong>
            <span>{user?.role === "ADMIN" ? "Quản trị viên" : user?.role === "OPERATOR" ? "Vận hành" : "Người duyệt"}</span>
          </div>
        </div>
        {authEnabled && (
          <button className="logout-button" onClick={logout} title="Đăng xuất">
            <LogOut size={18} />
          </button>
        )}
      </div>
    </header>
  );
}
