import { Power } from "lucide-react";
import type { ManagedUser } from "../../services/apiClient";

const roleNames: Record<ManagedUser["role"], string> = { ADMIN: "Quản trị", OPERATOR: "Vận hành", REVIEWER: "Người duyệt" };

export function AccountTable({ users, changingId, onToggle }: { users: ManagedUser[]; changingId: string; onToggle: (user: ManagedUser) => void }) {
  return (
    <div className="account-table-wrap">
      <table className="account-table">
        <thead><tr><th>Người dùng</th><th>Vai trò</th><th>Trạng thái</th><th>Ngày tạo</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
        <tbody>{users.map((user) => <tr key={user.id}>
          <td><strong>{user.name}</strong><span>{user.email}</span></td>
          <td><span className={`role-badge ${user.role.toLowerCase()}`}>{roleNames[user.role]}</span></td>
          <td><span className={`account-status ${user.active ? "active" : "inactive"}`}>{user.active ? "Đang hoạt động" : "Đã khóa"}</span></td>
          <td>{new Date(user.createdAt).toLocaleDateString("vi-VN")}</td>
          <td><button className="account-toggle" disabled={changingId === user.id} onClick={() => onToggle(user)}><Power size={15} />{user.active ? "Khóa" : "Mở lại"}</button></td>
        </tr>)}</tbody>
      </table>
    </div>
  );
}
