# Graduation Studio

## Chạy toàn bộ dự án

Yêu cầu: đã cài Node.js, Docker Desktop và đã tạo file `.env`.

Tại thư mục gốc, chỉ chạy một lệnh:

```powershell
npm run dev
```

Lệnh này tự kiểm tra và mở Docker Desktop trên Windows khi cần, khởi động Redis, sau đó chạy đồng thời:

- Giao diện: <http://127.0.0.1:5173>
- Backend API: <http://127.0.0.1:3001/api>
- Swagger: <http://127.0.0.1:3001/docs>

Nhấn `Ctrl + C` để dừng frontend và backend. Khi muốn dừng cả Redis:

```powershell
npm run infra:down
```

## Luồng vận hành

1. Tạo đợt và tải ba ảnh mẫu: banner, áo blouse, áo lễ phục.
2. Xem danh sách sinh viên trực tiếp từ API, chọn ngành và số lượng cần xử lý.
3. Hệ thống tải ít nhất một ảnh gốc của mỗi sinh viên về storage; gắn nhãn loại áo là tùy chọn.
4. Tạo banner trực tiếp trong một lần gọi bằng đúng thứ tự: ảnh gốc sinh viên, mẫu lễ phục, mẫu blouse, mẫu banner. Không còn bước ghép áo và duyệt ảnh trung gian.
5. Xuất ZIP bàn giao bước tiếp theo. Trong ZIP có `danh-sach-ban-giao.xlsx` (toàn bộ dữ liệu, các đường dẫn ảnh cũ/mới), `anh-cu/` (ảnh gốc người học nộp) và `anh-moi/` (banner đã duyệt).

## Các lệnh riêng khi cần sửa lỗi

```powershell
npm run dev:web     # chỉ chạy React
npm run dev:api     # chỉ chạy NestJS
npm run infra:up    # chỉ khởi động Redis
npm run build       # kiểm tra build production
```
