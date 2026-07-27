import { useEffect, useState } from "react";
import { PageHeader } from "../components/PageHeader";
import { AccountForm } from "../features/accounts/AccountForm";
import { AccountTable } from "../features/accounts/AccountTable";
import { api, type ManagedUser } from "../services/apiClient";

export function AccountsPage() {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [changingId, setChangingId] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    api.listUsers().then(setUsers).catch((reason) => setError(reason instanceof Error ? reason.message : "Không tải được tài khoản.")).finally(() => setLoading(false));
  }, []);
  const toggle = async (user: ManagedUser) => {
    try {
      setChangingId(user.id);
      setError("");
      const result = await api.setUserActive(user.id, !user.active);
      setUsers((items) => items.map((item) => item.id === result.id ? { ...item, active: result.active } : item));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không đổi được trạng thái tài khoản.");
    } finally {
      setChangingId("");
    }
  };
  return (
    <section className="page-surface">
      <PageHeader eyebrow="QUẢN TRỊ HỆ THỐNG" title="Tài khoản và quyền thao tác" description="Cấp đúng vai trò cho từng người. Người duyệt chỉ xem và duyệt ảnh; nhân sự vận hành được nhập dữ liệu và chạy lô." aside={<span className="page-chip">{users.filter((user) => user.active).length} tài khoản hoạt động</span>} />
      {error && <div className="inline-error" role="alert">{error}</div>}
      <div className="accounts-layout"><AccountForm onCreated={(user) => setUsers((items) => [...items, user])} />{loading ? <div className="dashboard-loading">Đang tải tài khoản...</div> : <AccountTable users={users} changingId={changingId} onToggle={toggle} />}</div>
    </section>
  );
}
