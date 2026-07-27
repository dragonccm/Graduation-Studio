import { LockKeyhole, Mail } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useAuth } from "./AuthProvider";

export function LoginForm() {
  const { login } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      setSubmitting(true);
      setError("");
      await login(String(data.get("email")), String(data.get("password")));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không đăng nhập được.");
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <form className="login-form" onSubmit={submit}>
      <label><span>Email</span><div className="login-input"><Mail size={18} /><input name="email" type="email" autoComplete="username" placeholder="ten@donvi.edu.vn" required /></div></label>
      <label><span>Mật khẩu</span><div className="login-input"><LockKeyhole size={18} /><input name="password" type="password" autoComplete="current-password" minLength={10} required /></div></label>
      {error && <div className="inline-error" role="alert">{error}</div>}
      <button className="primary-button login-button" disabled={submitting}>{submitting ? "Đang kiểm tra tài khoản..." : "Đăng nhập"}</button>
    </form>
  );
}
