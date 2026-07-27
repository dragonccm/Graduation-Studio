import { Image, ShieldCheck, Users } from "lucide-react";
import { LoginForm } from "../features/auth/LoginForm";

export function LoginPage() {
  return (
    <main className="login-page">
      <section className="login-intro">
        <div className="login-brand"><span className="brand-symbol">G</span><strong>Graduation Studio</strong></div>
        <div className="login-copy"><span>HỆ THỐNG VẬN HÀNH ẢNH TỐT NGHIỆP</span><h1>Kiểm soát 2.000 banner trong một quy trình rõ ràng.</h1><p>Nhập dữ liệu, tạo ảnh theo lô, duyệt kết quả và xuất file theo lớp. Mỗi tài khoản chỉ thấy đúng phần việc được giao.</p></div>
        <div className="login-benefits"><span><Image size={18} />Tạo ảnh theo lô</span><span><Users size={18} />Nhiều người duyệt</span><span><ShieldCheck size={18} />Phân quyền theo vai trò</span></div>
      </section>
      <section className="login-panel"><div className="login-panel-inner"><span className="login-eyebrow">ĐĂNG NHẬP NỘI BỘ</span><h2>Tiếp tục công việc</h2><p>Dùng tài khoản được quản trị viên cấp.</p><LoginForm /></div></section>
    </main>
  );
}
