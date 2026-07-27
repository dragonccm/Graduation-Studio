import { PageHeader } from "../components/PageHeader";
import { ChangePasswordForm } from "../features/auth/ChangePasswordForm";
import { useAuth } from "../features/auth/AuthProvider";

export function ProfilePage() {
  const { user } = useAuth();
  const role = user?.role === "ADMIN" ? "Quản trị viên" : user?.role === "OPERATOR" ? "Nhân sự vận hành" : "Người duyệt ảnh";
  return (
    <section className="page-surface">
      <PageHeader eyebrow="TÀI KHOẢN CỦA TÔI" title="Thông tin đăng nhập" description="Kiểm tra đúng tài khoản đang dùng và đổi mật khẩu tạm trước khi vận hành dữ liệu thật." />
      <div className="profile-layout"><article className="profile-summary"><span className="avatar profile-avatar">{user?.name.slice(0, 1).toUpperCase()}</span><strong>{user?.name}</strong><span>{user?.email}</span><div><span>Vai trò</span><strong>{role}</strong></div></article><ChangePasswordForm /></div>
    </section>
  );
}
