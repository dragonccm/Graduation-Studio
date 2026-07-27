import { UserPlus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { api, type ManagedUser } from "../../services/apiClient";

export function AccountForm({ onCreated }: { onCreated: (user: ManagedUser) => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      setSaving(true);
      setError("");
      const user = await api.createUser({
        name: String(data.get("name")),
        email: String(data.get("email")),
        password: String(data.get("password")),
        role: String(data.get("role")) as ManagedUser["role"],
      });
      onCreated(user);
      form.reset();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không tạo được tài khoản.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <form className="account-form" onSubmit={submit}>
      <div className="account-form-title"><span><UserPlus size={19} /></span><div><strong>Cấp tài khoản mới</strong><p>Mật khẩu phải có ít nhất 10 ký tự.</p></div></div>
      <div className="account-fields">
        <label>Họ và tên<input name="name" required placeholder="Ví dụ: Nguyễn Ngọc Trâm" /></label>
        <label>Email<input name="email" type="email" required placeholder="ten@donvi.edu.vn" /></label>
        <label>Vai trò<select name="role" defaultValue="REVIEWER"><option value="REVIEWER">Người duyệt — chỉ duyệt ảnh</option><option value="OPERATOR">Vận hành — nhập và tạo ảnh</option><option value="ADMIN">Quản trị — toàn quyền</option></select></label>
        <label>Mật khẩu tạm<input name="password" type="password" minLength={10} required autoComplete="new-password" /></label>
      </div>
      {error && <div className="inline-error" role="alert">{error}</div>}
      <button className="primary-button compact-button" disabled={saving}>{saving ? "Đang tạo tài khoản..." : "Tạo tài khoản"}</button>
    </form>
  );
}
