import { KeyRound } from "lucide-react";
import { useState, type FormEvent } from "react";
import { api } from "../../services/apiClient";
import { useAuth } from "./AuthProvider";

export function ChangePasswordForm() {
  const { logout } = useAuth();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const currentPassword = String(data.get("currentPassword"));
    const newPassword = String(data.get("newPassword"));
    if (newPassword !== String(data.get("confirmPassword"))) {
      setError("Mật khẩu nhập lại chưa khớp.");
      return;
    }
    try {
      setSaving(true);
      setError("");
      await api.changePassword(currentPassword, newPassword);
      logout();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không đổi được mật khẩu.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <form className="change-password-form" onSubmit={submit}>
      <div className="password-form-title"><span><KeyRound size={20} /></span><div><strong>Đổi mật khẩu</strong><p>Sau khi đổi, hệ thống sẽ yêu cầu đăng nhập lại.</p></div></div>
      <label>Mật khẩu hiện tại<input name="currentPassword" type="password" minLength={10} required autoComplete="current-password" /></label>
      <label>Mật khẩu mới<input name="newPassword" type="password" minLength={12} required autoComplete="new-password" /><small>Ít nhất 12 ký tự.</small></label>
      <label>Nhập lại mật khẩu mới<input name="confirmPassword" type="password" minLength={12} required autoComplete="new-password" /></label>
      {error && <div className="inline-error" role="alert">{error}</div>}
      <button className="primary-button" disabled={saving}>{saving ? "Đang đổi mật khẩu..." : "Đổi mật khẩu và đăng nhập lại"}</button>
    </form>
  );
}
