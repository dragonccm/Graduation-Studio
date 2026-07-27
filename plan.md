# Graduation Banner Generator — Development Plan v2
---

## 1. Mục tiêu sản phẩm

Xây dựng hệ thống vận hành để tạo banner tốt nghiệp số lượng lớn (1.000–3.000 sinh viên mỗi chiến dịch) từ:

1. Ảnh sinh viên mặc áo blouse trắng.
2. Ảnh sinh viên mặc áo cử nhân.
3. Ảnh mẫu thể hiện bố cục/phong cách mong muốn.

Hệ thống tạo ảnh bằng AI, theo dõi tiến trình từng ảnh, cho phép duyệt/tạo lại và xuất kết quả theo chiến dịch hoặc lớp.

### Giả định vận hành đã chốt

- Hạ tầng phần cứng và chi phí API được đảm bảo; không tối ưu theo hướng tiết kiệm quota.
- Sinh viên đã đồng thuận với trường; hệ thống chỉ xử lý ảnh của sinh viên có xác nhận cho phép. Bằng chứng đồng thuận phải được lưu trong dữ liệu (xem mục 8).
- Provider mặc định là link ImageFX hiện tại; Gemini API là phương án thay thế khi link chết hoặc chất lượng không đạt. Kiến trúc phải cho phép chuyển đổi mà không sửa worker.

### Các con số mục tiêu (sẽ hiệu chỉnh sau PoC)

| Chỉ số | Mục tiêu |
|---|---|
| Thời gian máy chạy hết 3.000 ảnh (lượt đầu) | ≤ 6 giờ ở concurrency 8 |
| Tỷ lệ ảnh đạt ngay lần đầu (giữ đúng khuôn mặt) | ≥ 70% (đo bằng PoC) |
| Thời gian duyệt trung bình/ảnh ở tầng lọc nhanh | 5–8 giây |
| Tổng thời gian một chiến dịch 3.000 người | ≤ 1 tuần với 2–3 người duyệt |

---

## 2. Quy ước giao diện

- Phong cách hiện đại, gọn gàng, sáng, lấy cảm hứng từ hệ sinh thái sản phẩm Google.
- Tận dụng không gian hiển thị: sidebar hẹp có thể thu gọn, khu vực nội dung full-width, bảng dữ liệu có mật độ cao.
- Font bắt buộc và duy nhất: **Momo Trust Sans**. Font phải được nhúng cục bộ và áp dụng ở cấp toàn ứng dụng, bao gồm tiêu đề, nội dung, bảng, biểu mẫu, nút bấm, hộp thoại và thông báo. Component không được tự khai báo font khác; nếu có vấn đề về tải font hoặc quyền sử dụng thì phải báo rõ, không được âm thầm thay font thiết kế.
- Không dùng card lồng nhau, khoảng trắng lãng phí, hay giao diện chat-AI chung chung.
- Desktop là ưu tiên vận hành; tablet hỗ trợ đầy đủ; mobile tập trung trạng thái và thao tác duyệt cơ bản.
- Màu trạng thái nhất quán: xanh cho thao tác chính/hoàn tất, vàng cho chờ duyệt, đỏ cho lỗi.
- Mọi thao tác dài phải có trạng thái rõ ràng: skeleton/progress, toast, lỗi có thể hiểu và retry khi phù hợp.
- Câu chữ phải dùng ngôn ngữ nghiệp vụ dễ hiểu: đọc một lần biết ngay đây là gì, đang xảy ra gì và nút bấm sẽ làm gì. Ưu tiên “Tạo ảnh hàng loạt”, “Ảnh chờ kiểm tra”, “Tải ảnh đã duyệt”; tránh thuật ngữ nội bộ như `job`, `queue`, `output` trên UI người dùng.
- Review Workspace được thiết kế cho thao tác bằng phím tắt; chuột là phụ (xem mục 11).
- Hiệu ứng hover không được dùng `transform`, `translate`, `scale` hoặc làm thay đổi kích thước/vị trí phần tử. Hover chỉ được đổi màu nền, màu chữ, màu viền hoặc độ nổi rất nhẹ để giao diện ổn định khi thao tác liên tục.
- Các màn hình danh sách phải phục vụ tối thiểu 2.000 banner trong một chiến dịch: phân trang phía server, lọc/tìm kiếm phía server và lazy-load thumbnail; không tải toàn bộ bản ghi hoặc ảnh vào bộ nhớ trình duyệt.

---

## 3. Quy ước mã nguồn

### Frontend

- Dùng React + TypeScript.
- Mỗi `page` chỉ làm nhiệm vụ route, layout, ghép feature và điều phối state cấp cao.
- Tách component theo vùng UI/nghiệp vụ; không viết toàn bộ màn hình trong một file.
- Tách riêng `pages`, `features`, `components`, `hooks`, `services`, `types`, `utils`.
- Component hoặc module phức tạp nên dưới 250 dòng; tách tiếp khi chứa nhiều vùng UI hoặc logic không cùng trách nhiệm.
- Bảng dữ liệu lớn dùng page size 50–100 bản ghi; nếu cần cuộn liên tục phải dùng virtualization. Query cache chỉ giữ các trang đang xem và thumbnail phải có kích thước riêng cho UI.

### Backend

- Tách rõ `controller -> service -> repository -> database/provider client`.
- Controller không chứa nghiệp vụ hay query database.
- Một file ưu tiên dưới 250–300 dòng; tách theo domain/trách nhiệm trước khi trở thành file lớn.
- Dữ liệu vào/ra có DTO/schema rõ ràng; không dùng dữ liệu ngầm dựa vào tên file hoặc URL.
- Mọi tương tác với AI provider đi qua interface `GenerationProvider` (mục 6); worker và service không được import trực tiếp client cụ thể.

---

## 4. Backend stack đã chốt

```text
Node.js + TypeScript
NestJS + Fastify
Prisma + Neon PostgreSQL
BullMQ + Redis
Sharp
Swagger/OpenAPI
Jest + Supertest
Docker Compose
```

### Lý do kiến trúc

- NestJS giúp module hóa backend nhất quán với React/TypeScript.
- Fastify là HTTP adapter ưu tiên hiệu năng.
- BullMQ + Redis chạy các job AI dài, có delay, retry, hai mức ưu tiên và worker độc lập với HTTP API.
- Prisma quản lý model, migration và truy vấn Neon PostgreSQL.
- Sharp làm hai việc: kiểm tra metadata ảnh đầu vào, và **auto-check ảnh đầu ra trước khi vào hàng duyệt** (mục 11).
- Không chạy AI model local; backend gọi AI provider qua HTTP API.

### Quy ước riêng cho Neon + worker

- Worker chạy dài phải dùng **pooled connection string** (PgBouncer endpoint của Neon) để tránh cạn kiệt connection.
- HTTP API và worker dùng hai connection pool tách biệt, cấu hình qua environment.

---

## 5. Environment

```env
# Đã có
API_KEY=
POSTGRES_URL=              # pooled endpoint cho worker
POSTGRES_URL_DIRECT=       # direct endpoint cho migration

# Provider
GENERATION_PROVIDER=imagefx          # imagefx | gemini
GEMINI_API_KEY=                      # chỉ cần khi chuyển provider

# Danh sách sinh viên
STUDENT_API_ENDPOINT_URL=
STUDENT_API_ENDPOINT_KEY=            # client-id:JWT; chỉ backend được đọc
STUDENT_API_TIMEOUT_MS=30000
STUDENT_API_CACHE_TTL_MS=300000

# Queue & worker
REDIS_URL=redis://redis:6379/0
GENERATION_CONCURRENCY=8             # hiệu chỉnh sau PoC; bắt đầu 5–10
GENERATION_DISPATCH_DELAY_MS=1000    # hiệu chỉnh sau PoC
GENERATION_POLL_INTERVAL_MS=5000
GENERATION_MAX_RETRIES=3
BATCH_MAX_SIZE=200                   # kích thước batch tối đa

# Storage
STORAGE_MODE=local                   # local | s3
UPLOADS_DIR=./uploads
S3_ENDPOINT=
S3_BUCKET=
S3_ACCESS_KEY=
S3_SECRET_KEY=
```

Quy tắc bảo mật:

- `API_KEY`, `GEMINI_API_KEY` và `POSTGRES_URL` chỉ tồn tại ở backend.
- React không được gọi trực tiếp AI provider.
- Không commit file `.env`.
- Giá trị concurrency, delay và batch size phải hiển thị (read-only) ở khu vực quản trị để người vận hành biết hệ thống đang chạy với cấu hình nào.

---

## 6. AI provider và lớp trừu tượng

### Kiến trúc provider

Mọi provider implement chung một interface; worker chỉ biết interface này:

```text
GenerationProvider (interface)
  createTask(input: GenerationInput): Promise<{ providerTaskId: string }>
  checkTask(providerTaskId): Promise<TaskStatus>        # pending | success | failed
  downloadResult(providerTaskId): Promise<FileRef>

ImageFxProvider implements GenerationProvider   # provider mặc định
GeminiProvider  implements GenerationProvider   # phương án thay thế
```

Quy tắc:

- Chọn provider qua `GENERATION_PROVIDER`; đổi provider = đổi env + restart worker, không sửa code worker.
- **Gemini là API đồng bộ** (trả ảnh ngay trong response). `GeminiProvider` bọc lại thành mô hình bất đồng bộ: `createTask` thực hiện generate và lưu kết quả, `checkTask` trả `success` ngay lần đầu. Worker không cần biết khác biệt.
- Mỗi `generation_job` ghi lại `provider` đã dùng để audit và so sánh chất lượng.
- Prompt không chuyển đổi 1:1 giữa hai provider. `template_versions` lưu prompt **theo từng provider** (mục 9); chuyển provider giữa chiến dịch không được phép dùng prompt của provider khác.

### ImageFX (mặc định)

Các endpoint đã test thành công:

```text
POST /api/image-task/create
POST /api/image-task/check
POST /api/download-image
```

Không đưa vào production flow:

```text
POST /api/grok/image-task/create  # trả HTTP 500 khi test
POST /api/upsample                # trả HTTP 500 khi test
```

### Luồng xử lý job

```text
React submit batch
  -> NestJS tạo generation_batch + generation_jobs trong PostgreSQL
  -> NestJS đưa jobs vào BullMQ (ưu tiên: normal)
  -> Worker lấy job theo concurrency + dispatch delay
  -> provider.createTask()
  -> lưu providerTaskId + trạng thái creating -> pending
  -> poll provider.checkTask() theo GENERATION_POLL_INTERVAL_MS
  -> provider.downloadResult() khi success
  -> lưu file kết quả + checksum
  -> Sharp auto-check (tỷ lệ khung, độ phân giải, file hợp lệ)
       -> đạt: job = review_required, vào hàng duyệt
       -> không đạt: tự động regenerate (tính vào retry)
  -> thất bại vượt retry: job = failed
```

### Quy tắc hiệu năng, retry và idempotency

- Web API chỉ enqueue job và trả kết quả ngay; không chờ AI hoàn thành.
- Delay và concurrency do BullMQ worker quản lý; không `sleep` trong HTTP controller.
- **Idempotency bắt buộc:** chỉ gọi `createTask` khi job chưa có `providerTaskId`. Nếu đã có (retry sau lỗi mạng), đi thẳng vào poll. Không bao giờ tạo trùng task cho cùng một job.
- Retry tối đa theo `GENERATION_MAX_RETRIES`, exponential backoff cho lỗi mạng hoặc HTTP 5xx.
- Không retry vô hạn; không gọi endpoint provider đã bị vô hiệu hóa.
- **Hai mức ưu tiên trong BullMQ:** job regenerate (từ review reject hoặc auto-check fail) có ưu tiên cao hơn job mới, để lớp đang duyệt được hoàn thiện dứt điểm trước khi hệ thống chuyển sang lớp tiếp theo.

---

## 7. Lưu trữ và dữ liệu minh bạch

- `uploads/` chỉ dùng cho local development. **Object storage S3-compatible (R2/S3/MinIO) phải sẵn sàng trước batch thật đầu tiên** — không để đến cuối lộ trình. Service interface không đổi giữa hai mode.
- Ước lượng dung lượng chiến dịch 3.000 người: 2 ảnh nguồn + trung bình 1,5 ảnh output/người ≈ 10.000–15.000 file, 30–80 GB tùy độ phân giải. Bucket và lifecycle policy tính theo con số này.
- PostgreSQL chỉ lưu metadata, trạng thái, checksum và đường dẫn file; không lưu Base64 ảnh.
- Text như họ tên, logo, ngày tốt nghiệp phải render bằng code sau khi AI tạo phần hình; không giao cho AI sinh chữ.
- Mọi lần tạo ảnh phải truy vết được: sinh viên, chiến dịch, template version, prompt version, **provider**, model, providerTaskId, thời gian, retry, lỗi và người duyệt.

---

## 8. Database model

```text
users
campaigns
students              # + consent_confirmed_at, consent_source
assets
templates
template_versions     # + provider, prompt theo provider
generation_batches    # tối đa BATCH_MAX_SIZE job/batch
generation_jobs       # + provider, provider_task_id, auto_check_result
generation_outputs
reviews               # + assigned_to (chống duyệt trùng)
audit_logs
```

### Quy tắc dữ liệu quan trọng

- `students.consent_confirmed_at` và `consent_source` là **bắt buộc**; hệ thống từ chối tạo job cho sinh viên chưa có xác nhận. Đây là chốt chặn kỹ thuật cho cam kết "chỉ xử lý ảnh sinh viên đã cho phép".
- Một batch thuộc về đúng một campaign; khuyến nghị chia batch theo lớp, tối đa `BATCH_MAX_SIZE` (mặc định 200) để lỗi không lan rộng và tiến độ dễ theo dõi.
- `reviews.assigned_to`: khi người duyệt mở một ảnh, hệ thống khóa mềm (soft lock, hết hạn sau N phút) để hai người không duyệt trùng. Có thể phân công cả batch cho một người duyệt.

### Trạng thái `generation_jobs`

```text
draft -> queued -> creating -> pending -> downloading
                                            -> auto_check
                                                 -> review_required -> approved
                                                                    -> rejected -> queued (regenerate, ưu tiên cao)
                                                 -> queued (auto-check fail, regenerate)
  (mọi bước) -> failed (khi vượt GENERATION_MAX_RETRIES)
```

Quy ước: **mọi ảnh qua auto-check đều phải vào `review_required`** — không có đường tắt sang approved. Con người là chốt chất lượng cuối cùng.

---

## 9. Cấu trúc backend

```text
src/
  modules/
    campaigns/
    students/
    templates/
    assets/
    generations/
      generations.controller.ts
      generations.service.ts
      generations.repository.ts
      generations.processor.ts        # BullMQ worker
      providers/
        generation-provider.interface.ts
        imagefx.provider.ts
        gemini.provider.ts
        provider.factory.ts           # chọn theo GENERATION_PROVIDER
      auto-check/
        auto-check.service.ts         # Sharp: tỷ lệ, độ phân giải, file hợp lệ
      dto/
      entities/
    reviews/
  common/
    config/
    database/
    queue/
    storage/                          # local | s3, cùng interface
    guards/
```

---

## 10. Màn hình MVP

Chia hai đợt theo giá trị lõi:

### Đợt 1 — lõi vận hành

1. **Template Setup**: ảnh mẫu, prompt chuẩn theo provider, tỷ lệ đầu ra.
2. **Student Import**: import CSV/Excel, ghép ảnh, kiểm tra consent, báo lỗi từng dòng.
3. **Batch Generation**: tạo batch theo lớp, theo dõi tiến độ, tạm dừng/tiếp tục batch.
4. **Review Workspace**: xem mục 11 — đây là màn hình được đầu tư nhiều nhất.

### Đợt 2 — vận hành đầy đủ

5. **Dashboard**: tổng số job, trạng thái, lỗi, tiến độ batch, cấu hình worker hiện tại.
6. **Campaigns**: quản lý đợt tốt nghiệp.
7. **Export Center**: xuất ảnh đã duyệt theo chiến dịch/lớp (zip theo lớp, đặt tên file theo mã sinh viên).

---

## 11. Review Workspace — thiết kế cho khối lượng lớn

Với 3.000 ảnh, khâu duyệt là nút cổ chai thật sự của chiến dịch (ước tính 15–25 giờ người nếu duyệt từng ảnh kỹ). Thiết kế hai tầng:

### Tầng 1 — Lọc nhanh (mục tiêu 5–8 giây/ảnh)

- Lưới ảnh lớn, hiển thị ảnh output cạnh thumbnail ảnh nguồn.
- Phím tắt: `A` approve, `R` reject, `S` nghi ngờ (đẩy sang tầng 2), `→` ảnh tiếp theo.
- Bộ lọc: theo batch/lớp, theo trạng thái, "chưa duyệt của tôi".
- Đếm tiến độ theo batch, hiển thị tốc độ duyệt.

### Tầng 2 — Soi kỹ

- Chỉ các ảnh đánh dấu "nghi ngờ" vào chế độ này.
- So sánh cạnh nhau: ảnh blouse trắng, ảnh cử nhân, ảnh mẫu, ảnh AI — zoom đồng bộ.
- Reject phải chọn lý do (sai mặt, lỗi tay/chi tiết, sai bố cục, khác) — lý do được lưu để phân tích và cải thiện prompt.

### Phân công và chống trùng

- Khóa mềm khi mở ảnh; phân công batch theo người duyệt.
- Nhiều người duyệt song song trên các batch khác nhau là kịch bản mặc định.

### Auto-check trước hàng duyệt

Sharp kiểm tra tự động mọi ảnh output trước khi vào hàng duyệt: đúng tỷ lệ khung, đạt độ phân giải tối thiểu, file không hỏng, không phải ảnh đen/trắng toàn phần. Ảnh rớt kiểm tra tự động regenerate ngay, không tốn mắt người.

---

## 12. Bài toán thông lượng và nhân lực

Số liệu lập kế hoạch (hiệu chỉnh sau PoC):

| Kịch bản | Concurrency | Thời gian máy (3.000 ảnh, lượt đầu) | Cộng ~30% regenerate |
|---|---|---|---|
| Thận trọng | 5 | ~8–9 giờ | ~11 giờ |
| Mục tiêu | 8 | ~5–6 giờ | ~7–8 giờ |
| Tích cực | 10+ | ~4 giờ | ~5–6 giờ |

Nhân lực duyệt (với UI hai tầng):

| Số người duyệt | Thời gian duyệt 3.000 ảnh |
|---|---|
| 1 | 3–4 ngày làm việc |
| 2 | ~2 ngày |
| 3 | ~1 ngày |

Kết luận lập kế hoạch: **máy chạy 1 ngày, người duyệt 1–4 ngày tùy nhân lực**. Chiến dịch 3.000 người gói trong một tuần là khả thi nếu tỷ lệ đạt lần đầu ≥ 70%.

---

## 13. Giai đoạn PoC bắt buộc (trước batch thật đầu tiên)

Chạy 30–50 sinh viên thật qua toàn bộ pipeline để đo ba con số quyết định:

1. **Tỷ lệ giữ đúng khuôn mặt** (mục tiêu ≥ 70% đạt ngay lần đầu). Nếu dưới ngưỡng: tinh chỉnh prompt, hoặc kích hoạt so sánh với GeminiProvider trên cùng bộ ảnh.
2. **Thời gian trung bình/ảnh** ở concurrency dự kiến — hiệu chỉnh bảng thông lượng mục 12.
3. **Tỷ lệ reject và phân bố lý do reject** — hiệu chỉnh ước tính regenerate và cải thiện template.

Kết quả PoC được ghi vào tài liệu này trước khi phê duyệt chạy chiến dịch đầu tiên.

---

## 14. Thứ tự triển khai

**Giai đoạn 0 — Chuẩn bị**
1. Xác minh license font Momo Trust Sans; nếu có vướng mắc thì dừng và báo rõ, không tự đổi sang font khác.
2. Khởi tạo React, NestJS, Docker Compose, cấu hình environment.
3. Kết nối Prisma với Neon (pooled + direct endpoint); migration cho model lõi, bao gồm trường consent.

**Giai đoạn 1 — Lõi backend**
4. Xây module assets/templates/campaigns/students (kèm chốt chặn consent).
5. Xây `GenerationProvider` interface + `ImageFxProvider` theo luồng đã test; `GeminiProvider` để stub nhưng interface chốt ngay.
6. Thêm Redis, BullMQ hai mức ưu tiên, worker với idempotency và retry/backoff.
7. Auto-check service bằng Sharp.
8. Storage interface local + S3-compatible; **S3 sẵn sàng trước batch thật đầu tiên**.

**Giai đoạn 2 — Lõi UI và PoC**
9. UI Template Setup + tạo một ảnh + Review Workspace tầng 2 (soi kỹ).
10. **Chạy PoC 30–50 sinh viên thật; ghi kết quả vào mục 13.**

**Giai đoạn 3 — Vận hành số lượng lớn**
11. Student Import (CSV/Excel, kiểm tra consent, báo lỗi từng dòng).
12. Batch Generation theo lớp, tạm dừng/tiếp tục, graceful shutdown + resume worker.
13. Review Workspace tầng 1 (lọc nhanh, phím tắt, phân công, khóa mềm).
14. Audit log đầy đủ.

**Giai đoạn 4 — Hoàn thiện**
15. Dashboard, Campaigns, Export Center.
16. Phân quyền.
17. GeminiProvider hoàn chỉnh + prompt riêng cho Gemini trong template_versions (kích hoạt được ngay khi link ImageFX chết).

---

## 15. Tiêu chí hoàn thành MVP

- Tạo được campaign, nhập sinh viên (có chốt chặn consent) và upload ba loại ảnh.
- Tạo ảnh qua provider mặc định, theo dõi trạng thái và tải ảnh kết quả; chuyển provider bằng cách đổi environment, không sửa code.
- Hàng đợi có delay, concurrency, hai mức ưu tiên và retry cấu hình được; không bao giờ tạo trùng task cho một job (idempotency).
- Ảnh output qua auto-check tự động trước khi vào hàng duyệt.
- Review Workspace hai tầng, phím tắt, phân công người duyệt, lý do reject được lưu; duyệt/tạo lại và audit log đầy đủ.
- Batch tạm dừng/tiếp tục được; worker sống sót qua restart mà không mất job.
- PoC đã chạy và ba con số ở mục 13 đã được ghi nhận trước chiến dịch đầu tiên.
- Không lộ API key sang frontend; mọi dữ liệu/job truy vết được đến sinh viên, provider và người duyệt.

---

## 16. Rủi ro còn lại và cách theo dõi

| Rủi ro | Mức độ | Ứng phó |
|---|---|---|
| Link ImageFX chết giữa chiến dịch | Cao | GeminiProvider sẵn sàng kích hoạt qua env; prompt Gemini đã tinh chỉnh trước từ giai đoạn 4 |
| Tỷ lệ giữ khuôn mặt thấp hơn kỳ vọng | Cao | PoC đo trước; so sánh hai provider trên cùng bộ ảnh; cải thiện prompt theo lý do reject |
| Khâu duyệt chậm hơn dự kiến | Trung bình | UI hai tầng + phím tắt; tăng người duyệt; theo dõi tốc độ duyệt trên dashboard |
| Regenerate bão hòa hàng đợi | Trung bình | Hai mức ưu tiên; batch nhỏ theo lớp |
| Cạn connection Neon khi worker chạy dài | Thấp | Pooled endpoint bắt buộc cho worker |
| Chưa xác minh quyền dùng font Momo Trust Sans | Thấp | Xác minh ở giai đoạn 0; không tự thay font trong mã nguồn |

---

## 17. Trạng thái triển khai ngày 15/07/2026

### Đã hoàn thành và đã kiểm tra

- Cách chạy development đã được gom thành một lệnh `npm run dev`: tự bật Redis, frontend và backend; các lệnh chạy riêng vẫn được giữ để chẩn đoán lỗi.
- React + TypeScript + Vite, giao diện thao tác theo từng bước và dùng Momo Trust Sans từ package font cục bộ.
- NestJS + Fastify + Prisma kết nối Neon PostgreSQL; Redis + BullMQ chạy hàng đợi tạo ảnh.
- Tạo đợt tốt nghiệp, tải ảnh mẫu, nhập danh sách từ CSV, Excel hoặc API sinh viên, kiểm tra đồng thuận và ghép hai thư mục ảnh nguồn.
- API sinh viên trả 3.495 hồ sơ; 767 hồ sơ vừa xác nhận tham dự, có ảnh và chọn `allow_edit`. Trường chỉ phụ trách khối ngành dược và sức khỏe nên bước nhập cho chọn ngành (mục 19), lọc ra **322 hồ sơ**. Key chỉ được đọc ở backend, dữ liệu email/số điện thoại không được sao chép vào hệ thống banner. Ảnh sinh viên (`photo_url`, link MinIO hết hạn sau vài phút) được tải về storage của hệ thống ngay lúc nhập, không còn phụ thuộc vận hành tự tải/upload thủ công (mục 19).
- Mỗi lô tối đa 200 sinh viên; danh sách 2.000 sinh viên được kiểm tra thành 10 lô, không cần hiển thị toàn bộ 2.000 dòng cùng lúc.
- Worker có concurrency cấu hình được, delay toàn cục 1 giây giữa các lệnh tạo ảnh, retry/backoff, ưu tiên tạo lại và chống tạo trùng job.
- Redis smoke test xác nhận cùng một `jobId` chỉ có một job và job vẫn còn sau khi đóng/mở lại queue client; NestJS bật graceful shutdown hooks.
- ImageFX provider đã chạy thật một ảnh qua đủ trạng thái `QUEUED → PENDING → DOWNLOADING → REVIEW_REQUIRED`.
- Auto-check bằng Sharp; hàng duyệt nhanh/soi kỹ, phím tắt, khóa mềm, lý do từ chối, lịch sử output và audit log.
- Xuất ZIP chỉ gồm ảnh đã duyệt, chia thư mục theo lớp, tên file theo mã sinh viên, kèm file CSV danh sách.
- Dashboard hiển thị nhiều đợt, tiến độ và việc cần làm tiếp theo; có thể mở lại hoặc xóa đợt có xác nhận.
- Đăng nhập JWT, đổi mật khẩu, quản trị tài khoản và ba vai trò `ADMIN`/`OPERATOR`/`REVIEWER`; backend chặn quyền bằng guard thay vì chỉ ẩn nút trên UI. Token cũ mất hiệu lực khi đổi mật khẩu hoặc khóa tài khoản.
- Storage có driver local và S3-compatible, chuyển bằng `.env`; export ZIP dùng stream để không nạp toàn bộ 2.000 ảnh vào RAM.
- Health API kiểm tra trực tiếp Neon và storage đang chọn.
- Smoke test API đã chạy qua các luồng: CSV + Excel, tạo đợt + ghép ảnh + chia lô, duyệt + xuất ZIP.
- Bước Ghép áo (mục 18) đã chạy đủ luồng bằng `npm run test:outfits`: nhập sinh viên không khai tên file, khớp ảnh theo mã sinh viên, gán nhãn, lập kế hoạch (đồ thường → 2 ảnh, thiếu một vai → 1 ảnh), chặn chia lô khi thiếu ảnh mẫu áo, chia lô không tạo trùng, hàng duyệt ảnh ghép tách khỏi hàng duyệt banner, và duyệt đạt thì ảnh ghép mới trở thành ảnh nguồn.
- Bộ nhận diện áo đã chạy thật qua ứng dụng bằng `npm run test:classify`: đọc ảnh chân dung mặc blouse trắng từ storage, gọi `google/gemma-4-26B-A4B-it` trên stack nội bộ, nhận đúng nhãn `BLOUSE` với điểm tin cậy 0,95 và ghi vào database. Test này tách khỏi `test:api` vì phụ thuộc hạ tầng inference.
- Banner ra đúng khung ảnh mẫu (1024×1535) nhờ `BannerCanvasService`, chốt bằng `npm run test:canvas` (chạy offline, không gọi API tạo ảnh).
- Bộ test không còn phụ thuộc thư mục `template/`: ảnh dùng cho test nằm ở `backend/tests/fixtures/portrait.jpg`. Trước đây test trỏ thẳng vào ảnh trong `template/` và đã gãy khi trường thay ảnh mẫu.
- Frontend và backend build production thành công; `npm audit --omit=dev` không còn lỗ hổng được báo cáo.

### Chưa được phép xem là sẵn sàng chạy 2.000 ảnh thật

- **`.env` hiện đặt `AUTH_ENABLED=false`, nên môi trường đang chạy hoàn toàn không có xác thực**: mọi endpoint trả `200` cho request ẩn danh và guard tự gán vai ADMIN cục bộ. Vì vậy smoke test RBAC đang thất bại — đây là lỗi cấu hình, không phải lỗi mã nguồn. Phải bật lại `AUTH_ENABLED=true` trước khi coi phần phân quyền là đã kiểm tra, và trước bất kỳ lần chạy thật nào.
- Chưa đo được tỷ lệ ảnh ghép đạt lần đầu và tỷ lệ giữ đúng khuôn mặt của nhóm chỉ có ảnh đồ thường; hai số này phải nằm trong PoC mục 13.
- Bộ nhận diện áo đã chạy thật một ảnh qua Gemma 4 nhưng **chưa đo độ chính xác trên bộ ảnh thật**: chưa biết tỷ lệ gán nhãn đúng, nên chưa được bỏ qua bước người vận hành soát nhãn. Cần đo trong PoC.
- Stack inference dùng chung nhiều dự án và **chưa tách quyền theo dự án** (một API key chung cho cả LLM/embedding/reranker). Nếu chiến dịch chạy cùng lúc với dự án khác thì cần theo dõi VRAM và cân nhắc tách key.
- JWT trong `STUDENT_API_ENDPOINT_KEY` chỉ sống 60 phút và backend chỉ đọc lúc khởi động; mỗi lần đồng bộ phải cấp key mới và khởi động lại (xem mục 19).
- Chưa chạy PoC 30–50 sinh viên thật nên chưa có tỷ lệ giữ đúng khuôn mặt, thời gian trung bình/ảnh và tỷ lệ reject.
- Driver S3 đã có nhưng chưa thể kiểm tra bucket thật vì chưa có `S3_ENDPOINT`, `S3_BUCKET` và credentials; hệ thống đang chạy bằng local storage.
- `GeminiProvider` mới chốt interface, chưa có API key và prompt dự phòng đã kiểm chứng.
- Cần xác nhận quyền sử dụng Momo Trust Sans cho môi trường triển khai chính thức.

### Cổng kiểm soát trước khi chạy thật

Chỉ bấm chạy toàn bộ 2.000 ảnh sau khi đạt đủ bốn điều kiện: PoC 30–50 ảnh đạt ngưỡng chất lượng, storage S3 hoạt động, có ít nhất hai người duyệt được phân quyền, và đã thử phục hồi worker sau restart mà không mất hoặc tạo trùng job.

---

## 18. Bước ghép áo (chuẩn hóa ảnh nguồn)

### Vấn đề

Giả định ban đầu của hệ thống là mỗi sinh viên nộp đủ hai ảnh nguồn: một ảnh blouse trắng và một ảnh cử nhân. Thực tế không như vậy. Sinh viên đồng ý chỉnh sửa ảnh thường chỉ nộp **một** ảnh, và ảnh đó có thể là lễ phục, blouse, hoặc đồ thường.

Đường nhập từ API sinh viên còn nghiêm trọng hơn: API chỉ trả **một** `photoUrl` cho mỗi hồ sơ, nên trường hợp thiếu ảnh là mặc định chứ không phải ngoại lệ.

Hệ quả trên mã nguồn trước khi có mục này:

- `students.blouse_file_name` và `graduation_file_name` là `NOT NULL`, buộc mọi hồ sơ khai đủ hai tên file kể cả khi chỉ có một ảnh.
- `importExternal` gán cả hai trường cùng trỏ về `{studentCode}.jpg` — một ảnh đóng hai vai, không phản ánh thực tế.
- `findEligibleStudents` lọc bắt buộc có cả `BLOUSE` lẫn `GRADUATION`, nên sinh viên thiếu ảnh **bị loại âm thầm**: vận hành thấy 712 hồ sơ rồi chia lô ra ít hơn mà không có dòng nào giải thích.

### Nguyên tắc đã chốt

1. **Ảnh nguồn phải được phân loại trước khi dùng.** AI đề xuất nhãn, người vận hành có quyền sửa. Nhãn cuối cùng luôn là của con người nếu hai bên khác nhau.
2. **Ảnh áo do AI ghép là ảnh sinh ra, nên phải qua người duyệt** trước khi được dùng làm nguồn tạo banner. Đây là hệ quả trực tiếp của quy ước mục 8: không có đường tắt sang approved.
3. **Ảnh đồ thường vẫn dùng được**: ghép ra cả ảnh blouse lẫn ảnh lễ phục từ ảnh đó.
4. **Không sinh viên nào bị loại âm thầm.** Mọi hồ sơ không vào được lô banner phải có lý do hiển thị được.

### Luồng mới

```text
Nhập sinh viên + ảnh nguồn
  -> Phân loại ảnh (AI đề xuất -> người xác nhận/sửa)
       nhãn: BLOUSE | GRADUATION | CASUAL | UNCLASSIFIED
  -> Lập kế hoạch ghép áo: mỗi sinh viên thiếu vai nào thì tạo job cho vai đó
       có BLOUSE, thiếu GRADUATION  -> 1 job OUTFIT_GRADUATION
       có GRADUATION, thiếu BLOUSE  -> 1 job OUTFIT_BLOUSE
       chỉ có CASUAL               -> 2 job (OUTFIT_BLOUSE + OUTFIT_GRADUATION)
       đủ cả hai                   -> không cần ghép
       không có ảnh nào            -> báo cáo, không tạo job
  -> Lô ghép áo chạy qua đúng worker/provider/auto-check hiện có
  -> Ảnh ghép vào hàng duyệt nhanh (tầng 1)
       duyệt đạt   -> ảnh được ghi thành Asset (origin = SYNTHESIZED) và trở thành ảnh nguồn hợp lệ
       từ chối     -> tạo lại với ưu tiên cao (dùng lại cơ chế mục 6)
  -> Sinh viên đủ hai vai (dù nộp hay ghép) mới vào lô tạo banner
```

Điểm thiết kế quan trọng: **duyệt đạt chính là cửa biến ảnh ghép thành ảnh nguồn.** Không có trạng thái trung gian nào khác, nên không thể có ảnh ghép chưa duyệt lọt vào banner.

### Vì sao dùng lại `generation_jobs` thay vì bảng riêng

Job ghép áo và job banner khác nhau ở prompt và ảnh tham chiếu, còn lại giống hệt: cùng provider, cùng idempotency theo `provider_task_id`, cùng auto-check Sharp, cùng hàng duyệt, cùng khóa mềm, cùng lý do từ chối, cùng tạo lại ưu tiên cao, cùng audit log. Tách bảng riêng sẽ phải nhân đôi toàn bộ những thứ đó.

Phân biệt bằng một cột `slot` **không cho phép rỗng**:

```text
JobSlot   = BANNER | OUTFIT_BLOUSE | OUTFIT_GRADUATION
BatchKind = BANNER | OUTFIT
```

`slot` không rỗng cho phép giữ ràng buộc chống trùng ở mức database: `UNIQUE (batch_id, student_id, slot)`. Nếu dùng cột `target_role` cho phép NULL thì PostgreSQL coi các NULL là khác nhau, và ràng buộc chống trùng job banner sẽ mất tác dụng — đó là lý do chọn `slot` thay vì `kind` + `target_role`.

Một sinh viên chỉ có ảnh đồ thường cần hai job ghép trong cùng một lô; `slot` khiến hai job đó hợp lệ mà vẫn chặn được job trùng vai.

### Thay đổi model

```text
AssetRole      += CASUAL, UNCLASSIFIED, BLOUSE_TEMPLATE, GRADUATION_TEMPLATE
AssetOrigin     = UPLOADED | SYNTHESIZED          # mới
assets         += origin, classified_by, classification_confidence, source_asset_id
assets          : bỏ UNIQUE(student_id, role) -> INDEX(student_id, role)
students        : blouse_file_name, graduation_file_name -> NULL được
generation_jobs+= slot, source_asset_id
generation_batches += kind
campaigns      += blouse_prompt, graduation_prompt
```

Ràng buộc `UNIQUE(student_id, role)` phải bỏ vì một sinh viên có thể có nhiều ảnh chưa phân loại cùng lúc. "Mỗi vai chỉ một ảnh dùng được" chuyển thành quy tắc ở tầng service, kèm index để tra cứu nhanh.

### Ảnh mẫu áo (tham chiếu bắt buộc)

Không thể tả kiểu áo blouse hay lễ phục của trường bằng lời và mong AI đoán đúng màu, cổ áo, dây choàng. Mỗi đợt vì vậy có **ba** ảnh mẫu cấp đợt:

| Vai | Nội dung | Dùng ở đâu |
|---|---|---|
| `TEMPLATE` | Mẫu thành phẩm: bố cục/phong cách banner mong muốn | Job banner |
| `BLOUSE_TEMPLATE` | Ảnh áo blouse trắng của trường | Job `OUTFIT_BLOUSE` |
| `GRADUATION_TEMPLATE` | Ảnh áo cử nhân của trường | Job `OUTFIT_GRADUATION` |

Job ghép áo gửi cho provider đúng hai ảnh theo thứ tự **[ảnh sinh viên, ảnh mẫu áo]**, và prompt nói rõ ảnh thứ nhất là người cần giữ mặt, ảnh thứ hai là áo cần mặc vào. Ảnh sinh viên vẫn đến từ thư mục tải lên hàng loạt như cũ.

Thiếu ảnh mẫu áo thì **chặn ngay ở bước chia lô**, kèm tên vai còn thiếu — không để từng job chạy rồi mới chết trong worker.

### Bộ phân loại áo

Theo đúng cách mục 6 làm với `GenerationProvider`, bộ phân loại nằm sau một interface để không khóa vào một nhà cung cấp:

```text
OutfitClassifier (interface)
  classify(imageBase64, mimeType): Promise<{ outfit, confidence }>

OpenAiCompatibleOutfitClassifier   # bất kỳ endpoint OpenAI-compatible có thị giác
ManualOutfitClassifier             # mặc định khi chưa cấu hình: trả UNCLASSIFIED
```

Chọn bằng `OUTFIT_CLASSIFIER_URL` + `OUTFIT_CLASSIFIER_MODEL`; chưa cấu hình thì mọi ảnh chờ người vận hành gán nhãn và hệ thống vẫn chạy được. Không có biến bật/tắt riêng: có cấu hình là dùng.

**Đang chạy trên stack inference nội bộ của trường** (vLLM, `google/gemma-4-26B-A4B-it`, API tương thích OpenAI). Hai hệ quả đáng kể:

- **Ảnh sinh viên không rời hạ tầng của trường.** Đây là lựa chọn tốt hơn về dữ liệu cá nhân so với gửi ảnh sang dịch vụ đám mây, và phù hợp với cam kết ở mục 1.
- Không tốn chi phí API, nhưng **stack dùng chung nhiều dự án**: `OUTFIT_CLASSIFIER_CONCURRENCY` mặc định 4 để không chiếm GPU của dự án khác.

Điều này không mâu thuẫn với quy ước "không chạy AI model local" ở mục 4: backend vẫn chỉ gọi HTTP API, model chạy trên máy chủ riêng chứ không nằm trong tiến trình backend.

Số đo thực tế khi cấu hình xong: ~500ms mỗi ảnh, 17 token đầu ra, ổn định qua nhiều lượt. Ước tính 712 ảnh ở concurrency 4 mất khoảng 1,5 phút.

**Hai điều bắt buộc khi gọi model, đã kiểm chứng bằng thực nghiệm:**

1. `temperature: 0`. Ở nhiệt độ mặc định, model đi lạc khỏi schema, sinh chuỗi khoảng trắng dài rồi cụt giữa chừng vì hết token.
2. Prompt phải tự mô tả dạng JSON mong muốn, **không được chỉ dựa vào `response_format`**. Thiếu mô tả này thì kết quả hỏng y như trên.

Có đủ hai điều đó thì `response_format: json_schema` cho JSON sạch. Parser vẫn giữ khả năng bóc JSON khỏi khối ```` ```json ```` để dùng được cả với endpoint không hỗ trợ `response_format`.

Quy tắc: nhãn do người đặt luôn thắng nhãn AI; `classified_by` ghi lại `ai`, `operator` hay `system` (ảnh do hệ thống ghép), và `classification_confidence` lưu điểm tin cậy của AI — để audit và để đo độ chính xác của bộ phân loại sau PoC.

### Ảnh hưởng tới thông lượng

Bước ghép áo thêm 1–2 lượt gọi AI cho mỗi sinh viên thiếu ảnh, cộng một lượt duyệt nhanh. Với đường nhập từ API (một ảnh/người), gần như toàn bộ sinh viên cần ghép, nên phải coi đây là **một pha chạy máy riêng trước pha banner**, không phải chi phí phụ:

| Nhóm | Lượt AI | Lượt duyệt |
|---|---|---|
| Đủ hai ảnh | 0 | 0 |
| Thiếu một ảnh | 1 | 1 |
| Chỉ có đồ thường | 2 | 2 |

Bảng thông lượng mục 12 chỉ tính pha banner. PoC mục 13 phải đo thêm **tỷ lệ ảnh ghép đạt ngay lần đầu** và **tỷ lệ ảnh đồ thường giữ đúng khuôn mặt qua hai lần sinh liên tiếp** — nhóm đồ thường chịu rủi ro sai mặt cao nhất vì khuôn mặt đi qua AI hai lần trước khi tới banner.

### Bổ sung tiêu chí hoàn thành

- Không sinh viên nào bị loại khỏi lô mà không có lý do hiển thị được.
- Ảnh ghép chưa duyệt không bao giờ được dùng làm nguồn tạo banner.
- Mọi ảnh nguồn truy vết được là do sinh viên nộp hay do hệ thống ghép, ghép từ ảnh nào, ai duyệt.

### Hai luồng nhập, một giao diện — lỗi điều hướng đã sửa (16/07/2026)

Giao diện Đợt 1 ban đầu chỉ thiết kế cho một luồng: nhập CSV/Excel (khai sẵn tên file) → vận hành tự tải ảnh về máy → chọn hai thư mục ở màn hình **Ghép ảnh hàng loạt** (`/assets`) → hệ thống đối chiếu tên file. Khi thêm luồng nhập từ API (mục 19, ảnh tự động tải về server ngay lúc nhập) và bước Ghép áo (mục 18), giao diện cũ vẫn dẫn cả hai luồng qua đúng một đường đi, gây ra hai lỗi:

1. **Nút "Tiếp tục" sau khi nhập từ API vẫn điều hướng sang `/assets`** — màn hình chọn thư mục ảnh trên máy. Với luồng API không có thư mục nào để chọn: ảnh đã nằm trên server rồi. Bấm vào đó không có ý nghĩa gì.
2. **Mục "Ghép áo" và "Kiểm tra dữ liệu" trong Sidebar chỉ hiện khi `mappings` (state suy ra từ File đã chọn cục bộ) khác rỗng.** Luồng API không bao giờ có `mappings` khác rỗng, nên hai mục này **biến mất khỏi menu** dù ảnh đã sẵn sàng xử lý.
3. **`PreflightPage` (bước Kiểm tra dữ liệu) tính `validCount` hoàn toàn từ `mappings` client-side.** Với luồng API, con số này **luôn bằng 0** — nút "Chia lô để tạo ảnh" khóa vĩnh viễn dù `outfits/overview` phía server báo nhiều sinh viên đã `ready`. Đây là lỗi nghiêm trọng nhất: nó chặn đứng bước chia lô banner cho toàn bộ luồng API, đúng con đường PoC mục 13 sẽ đi qua.

Cách vá: phân biệt luồng nhập bằng cờ `importedFromApi` (StudentImportPanel) và bằng việc `blouseFiles`/`graduationFiles` có rỗng hay không (Sidebar, PreflightPage) — không có file cục bộ nào nghĩa là ảnh đến từ server, phải hỏi thẳng server (`GET .../outfits/overview`) thay vì suy luận từ state trình duyệt.

```text
Nhập CSV/Excel  -> continueNext -> "/assets" (chọn thư mục, đối chiếu tên file)
Nhập từ API     -> continueNext -> "/outfits" (ảnh đã có sẵn, vào thẳng bước Ghép áo)

Sidebar "Ghép áo" / "Kiểm tra dữ liệu": hiện khi có sinh viên trong đợt,
  không còn phụ thuộc đã chọn thư mục cục bộ hay chưa.

PreflightPage: có file cục bộ -> dùng mappings (hành vi cũ, không đổi)
               không có file cục bộ -> dùng outfits/overview.ready làm validCount,
                 dẫn sang /outfits khi còn hồ sơ needs_label/needs_synthesis.
```

Bài học chung: **bất kỳ trạng thái nào quyết định điều hướng hoặc bật/tắt nút phải hỏi server khi có nhiều luồng dữ liệu**, không được suy luận từ state chỉ một luồng tạo ra. `mappings` là state hợp lệ cho luồng CSV trong cùng phiên trình duyệt, nhưng vô nghĩa (không phải "sai", mà đơn giản là rỗng) với bất kỳ dữ liệu nào tạo ra ngoài phiên đó — kể cả luồng API lẫn trường hợp vận hành đóng trình duyệt rồi quay lại sau khi worker AI đã ghép xong ảnh.

---

## 18b. Prompt và thứ tự ảnh

### Prompt do trường cung cấp

Hai prompt mặc định lấy nguyên văn từ `archiveprompt.md`, đặt trong `outfit.types.ts` và trả ra qua `GET /campaigns/default-prompts` để giao diện và worker không bao giờ lệch nhau:

| Prompt | Dùng cho | Nguồn |
|---|---|---|
| `VIRTUAL_TRY_ON_PROMPT` | Job ghép áo (cả hai vai) | archiveprompt.md — "thay đồ" |
| `DEFAULT_BANNER_PROMPT` | Job banner | archiveprompt.md — "đổi người" |

Prompt thử đồ **không nêu tên loại áo** — trang phục đến từ Ảnh 1. Nhờ vậy cùng một prompt dùng cho cả `OUTFIT_BLOUSE` lẫn `OUTFIT_GRADUATION`, chỉ ảnh mẫu áo là khác. `campaigns.blouse_prompt` / `graduation_prompt` vẫn cho phép ghi đè riêng từng vai.

Bản gốc của prompt banner gọi ảnh mẫu theo tên file (`2 người.png`) và gọi hai ảnh người là `Nguồn_1`/`Nguồn_2`. Model chỉ nhận ảnh theo **thứ tự**, không thấy tên file, nên các nhãn đã được đổi sang vị trí ảnh (FIRST/SECOND/THIRD). Nội dung còn lại giữ nguyên.

### Thứ tự ảnh là một phần của prompt

Đây là chỗ dễ hỏng nhất và không có gì trong kiểu dữ liệu bảo vệ được:

```text
Job ghép áo : [ảnh mẫu áo, ảnh sinh viên]                      # Ảnh 1 = trang phục, Ảnh 2 = ảnh gốc
Job banner  : [người mặc lễ phục, người mặc áo blouse, mẫu thành phẩm]
```

Cả hai thứ tự này ban đầu đều **bị đảo** trong `requireReferences`, phát hiện khi đối chiếu với prompt của trường. Đổi thứ tự ảnh mà không sửa prompt (hoặc ngược lại) sẽ làm model hiểu nhầm ảnh nào là người, ảnh nào là áo — kết quả hỏng nhưng không có lỗi nào được ném ra.

### Số đo thực tế ImageFX (16/07/2026)

Đã chạy thật với đúng ảnh mẫu của trường:

| Phép thử | Kết quả |
|---|---|
| Ghép lễ phục (2 ảnh vào) | 50–55 giây, giữ đúng mặt, lễ phục khớp chính xác mẫu (xanh + dải đỏ + mũ + tua vàng) |
| Tạo banner (3 ảnh vào) | 95 giây, bố cục và màu bám sát mẫu |

### Tỷ lệ khả dụng — đã dò bằng thực nghiệm

| Giá trị enum | Kết quả |
|---|---|
| `IMAGE_ASPECT_RATIO_PORTRAIT_THREE_FOUR` | 896×1200 (0,747) |
| `IMAGE_ASPECT_RATIO_PORTRAIT` | 768×1376 (0,558) |
| `..._PORTRAIT_TWO_THREE`, `..._PORTRAIT_NINE_SIXTEEN` | **Google từ chối** |

Banner mẫu của trường là 1024×1535 (**0,667**) — nằm **kẹt giữa** hai giá trị khả dụng, không xin thẳng được.

**Cái bẫy:** `POST /image-task/create` trả `200` cho **mọi** giá trị `aspectRatio`, kể cả chuỗi rác; lỗi chỉ lộ ra ở `check` dưới dạng `Invalid value at 'requests[0].image_aspect_ratio'`. Nghĩa là sai một chữ trong enum sẽ đốt trọn một lượt tạo ảnh mới báo lỗi. Đừng tin `create` trả 200 là tham số đúng.

Cách xử lý đã chốt: xin 3:4 rồi `BannerCanvasService` cắt về đúng khung của ảnh mẫu (`fit: cover`). So ảnh thật: cắt giữ nguyên logo, tiêu đề và cả hai nhân vật; đệm (`contain`) để lại hai dải kem trên dưới cắt ngang mảng đồ họa, nhìn ra ngay là letterbox. Khung đích lấy từ chính kích thước ảnh mẫu, nên đổi thiết kế không phải sửa code. Chốt bằng `npm run test:canvas`.

### Chữ nát là vấn đề CỠ CHỮ, không phải vấn đề tiếng Việt

Phát hiện quan trọng nhất, đo được trên cùng một model và cùng một prompt:

| Khung hình bước thay đồ | Chữ trên bìa bằng |
|---|---|
| Toàn thân (bản gốc của prompt) | "BỘ GIAO **BEE** VÀ ĐÀO TẠO", "TRƯỜNG **BAI ROC** NAM CẦN THƠ" |
| Bán thân | "BỘ GIÁO DỤC VÀ ĐÀO TẠO", "TRƯỜNG ĐẠI HỌC NAM CẦN THƠ" — **đúng hết** |

Chỉ khác cỡ. Vậy quy ước mục 7 ("không giao chữ cho AI") cần đọc lại cho đúng: model **viết được** tiếng Việt có dấu, nhưng chỉ khi chữ đủ lớn so với độ phân giải. Chữ nhỏ mới là chỗ hỏng.

Hệ quả kèm theo: khung hình bán thân vừa giữ khuôn mặt lớn hơn (ít sai lệch khi qua bước banner), vừa làm chữ trên đạo cụ đọc được. Vì vậy prompt thử đồ đã đổi từ "dựng dáng toàn thân" sang **bán thân, lấy tới ngang hông** — sửa đổi duy nhất so với bản gốc của trường, xem chú thích trong `outfit.types.ts`.

### Chạy trọn luồng qua ứng dụng (16/07/2026)

Một sinh viên đi hết ba bước thật, kịch bản nặng nhất (chỉ có ảnh đồ thường nên phải ghép cả hai áo):

| Chặng | Thời gian cộng dồn |
|---|---|
| Nhập sinh viên + ảnh gốc, chia lô ghép áo | 19s |
| Hai ảnh ghép xong, vào hàng duyệt | 97s |
| Duyệt đạt → thành ảnh nguồn, chia lô banner | 107s |
| Banner xong, đã cắt về khung mẫu | **179s** |

Kết quả: banner ra **1024×1535, khớp tuyệt đối khung ảnh mẫu**. Logo, tiêu đề, tagline và chữ trên bìa bằng đều đọc được; chỉ còn vài lỗi dấu lẻ ở dòng nhỏ nhất ("DẠI" thay vì "ĐẠI"). Ở bước thử đồ, chữ trên bìa bằng ra **đúng hoàn toàn**.

**Giới hạn của phép thử này — chưa được coi là PoC:** ảnh đầu vào là ảnh cắt từ chính banner mẫu, nên nó đã sẵn có bìa bằng, tư thế đẹp, ánh sáng studio và nền đồ họa. Ảnh đăng ký thật của sinh viên chỉ là chân dung nền trơn, không có đạo cụ. Hai trường hợp chưa đo:

- AI có tự dựng ra bìa bằng tốt nghiệp khi ảnh gốc không cầm gì không.
- Khuôn mặt giữ được bao nhiêu khi ảnh gốc là ảnh thẻ chất lượng thấp, không phải ảnh chụp studio.

Đây chính là hai câu hỏi PoC mục 13 phải trả lời trên 30–50 ảnh thật.

### Chạy thử với ảnh sinh viên thật, không cầm đạo cụ (16/07/2026)

Thử một ảnh nam sinh mặc sẵn lễ phục, nền xám studio, **không cầm bìa bằng** — đúng dạng ảnh đăng ký thật, không phải ảnh dàn dựng như lần thử trước. Trả lời được cả hai câu hỏi còn treo:

1. **AI tự dựng được bìa bằng** dù ảnh gốc không cầm gì. Cả hai nhân vật trong banner đều có bìa bằng đỏ đô đúng logo DNC, đúng khung viền vàng.
2. **Khuôn mặt giữ rất tốt ở bước ghép áo**: so ảnh gốc với ảnh ghép blouse — cùng góc mặt, cùng tóc, cùng nền, cùng tư thế khoanh tay. Bộ phân loại cũng nhận đúng `GRADUATION` với **tin cậy 1.0** trên ảnh thật này.

**Phát hiện mới, làm rõ thêm kết luận "chữ nát là vấn đề cỡ chữ" ở trên:** chữ trên bìa bằng còn phụ thuộc việc AI đang **sao chép** một chi tiết có sẵn trong ảnh nguồn hay đang **bịa ra từ đầu**. Banner lần này chữ nát nặng hơn hẳn lần thử trước, dù cùng cỡ chữ và cùng model:

| Lần thử | Ảnh nguồn có sẵn bìa bằng? | Chữ trên bìa bằng ở banner |
|---|---|---|
| Ảnh cắt từ banner mẫu | Có | Đọc được gần hết |
| Ảnh sinh viên thật, không cầm gì | Không — AI tự vẽ | Chỉ "BẰNG TỐT NGHIỆP" đọc đúng, phần còn lại nát |

Với 322 sinh viên thật, không ai cầm bìa bằng sẵn, nên **đây là tình huống sẽ xảy ra thường xuyên, không phải ngoại lệ**. Bìa bằng do AI tự dựng gần như chắc chắn không đọc được chữ nhỏ. Cần quyết định trước chiến dịch: chấp nhận (chữ nhỏ trên đạo cụ vốn không phải nội dung chính), hoặc ghép bìa bằng thật bằng Sharp sau khi AI tạo xong khung ảnh.

**Một điểm cần người vận hành quyết định, không phải lỗi kỹ thuật:** `DEFAULT_BANNER_PROMPT` yêu cầu nhân vật trên "biểu cảm vui tươi, cười rộng" và nhân vật dưới "nụ cười tự tin" — đúng nguyên văn archiveprompt.md. Ảnh thử có biểu cảm điềm tĩnh, và banner ra cười tươi lộ răng cho cả hai người, đúng như prompt yêu cầu. Điều này tự mâu thuẫn với quy tắc "giữ nguyên biểu cảm 100%" ở đoạn khác của cùng prompt gốc ("thay đồ"). Chưa sửa vì đây là lựa chọn thiết kế của trường, không phải lỗi — nhưng cần chốt trước PoC vì ảnh hưởng tới việc đo "giữ đúng khuôn mặt".

Đây vẫn là N=1, không đủ để kết luận tỷ lệ phần trăm — đúng việc mục 13 yêu cầu đo trên 30–50 ảnh thật.

---

## 19. Dữ liệu API sinh viên và lọc theo khối ngành

### Hai sự thật về dữ liệu nguồn, đã kiểm chứng trên 3.495 hồ sơ thật

**1. Field `khoa` chứa năm khóa, không phải tên khoa.** Giá trị thực tế là `2022`, `2021`, `2020`... Đây là **khóa** (niên khóa), không phải **khoa** (đơn vị đào tạo) — đúng cái bẫy chính tả tiếng Việt. Khảo sát toàn bộ field của API xác nhận **không field nào chứa tên khoa**: chỉ có `khoa` (năm khóa), `nganh` (ngành) và `lop` (mã lớp).

Hệ quả: trước đây backend ghi năm khóa vào cột `students.faculty`, làm cột đó mang dữ liệu sai nghĩa. Đã tách thành `students.cohort_year`; migration `20260716090000_student_cohort_year` chuyển các giá trị 4 chữ số từ `faculty` sang cột đúng và xóa `faculty`. Cột `faculty` giữ lại cho tương lai nếu API bổ sung tên khoa.

**Muốn lọc theo chuyên môn thì phải lọc theo `nganh`, không có đường nào khác.**

**2. Tên ngành không nhất quán.** Cùng một ngành có nhiều cách viết:

| Cách viết | Số hồ sơ đủ điều kiện |
|---|---|
| `Kỹ thuật Xét nghiệm y học` | 85 |
| `Kỹ thuật xét nghiệm y học` | 9 |

Lọc bằng danh sách khớp chính xác sẽ **âm thầm bỏ sót 9 sinh viên**. Vì vậy ngành được gom nhóm theo tên đã chuẩn hóa (`majorKey`: bỏ khoảng trắng thừa, không phân biệt hoa thường) trước khi hiển thị và trước khi lọc. Giao diện hiện rõ nhóm nào gộp từ mấy cách viết.

Lưu ý còn lại: `Dược học` (83) và `Dược` (3) **không** gom chung được vì là hai chuỗi khác nhau thật sự. Cả hai đều được gợi ý là khối sức khỏe nên người vận hành tích cả hai — đây là lý do phải cho người chọn thay vì lọc tự động.

### Chọn khối ngành khi nhập

Trường chỉ phụ trách khối ngành dược và sức khỏe, nên bước nhập từ API có bảng chọn ngành:

- Backend trả `majors[]` gồm `key`, `label`, `variants`, `total`, `eligible`, `suggested`.
- `suggested` bật theo từ khóa (`y khoa`, `y học`, `dược`, `điều dưỡng`, `y tế`, `răng hàm mặt`, `y sinh`, `hộ sinh`) và **chỉ là gợi ý tích sẵn** — quyết định cuối cùng là của người vận hành. Từ khóa không phải phân loại chính thức của trường, và năm sau trường mở ngành mới thì gợi ý có thể sót.
- `POST students/external/import` nhận `majors: string[]`; bỏ trống = nhập tất cả (giữ hành vi cũ). Danh sách chọn ra 0 sinh viên thì bị từ chối, không nhập im lặng.
- Audit log ghi lại số nhập, số bỏ qua theo ngành và danh sách ngành đã chọn.

Số liệu đo sáng 16/07/2026: 3.495 hồ sơ API, 767 đủ điều kiện, 35 nhóm ngành, **322 hồ sơ thuộc khối sức khỏe** (Y khoa 98, Kỹ thuật xét nghiệm y học 94, Dược học 83, Kỹ thuật hình ảnh y học 44, Dược 3). Sinh viên đăng ký liên tục nên các con số này đổi theo giờ — cùng ngày, đo lại buổi chiều đã ra 788 đủ điều kiện và 44 nhóm ngành. Coi các con số trong tài liệu này là ảnh chụp tại thời điểm đo, không phải hằng số; luôn lấy số liệu mới nhất từ màn hình Kiểm tra dữ liệu API trước khi quyết định.

### Ảnh sinh viên: link MinIO hết hạn sau vài phút

`photo_url` trong dữ liệu API là link MinIO có chữ ký (presigned URL), đổi mỗi vài phút để bảo mật cho sinh viên. Trước khi vá, hệ thống chỉ lưu `photoUrl` như một chuỗi text vào `Student.photoUrl` — **không có bước nào tải file ảnh về storage của trường**. Vận hành phải tự mở từng link, tải về máy, rồi upload thủ công qua màn hình Ghép ảnh. Với 322 sinh viên và link sống vài phút, việc này không khả thi: link chết trước khi vận hành tải hết ảnh thứ mười.

Cách vá — tải ảnh về storage **ngay lúc gọi API**, không bao giờ dựa vào việc link còn sống ở một bước sau:

```text
importExternal(campaignId, majors)
  -> ExternalStudentApiClient.list({ bypassCache: true })   # bắt buộc: cache
       danh sách mặc định 5 phút quá lâu để tin cậy cho việc tải file
  -> import metadata sinh viên (như cũ)
  -> StudentPhotoImportService.importMissingPhotos(...)
       tải song song có giới hạn (STUDENT_PHOTO_DOWNLOAD_CONCURRENCY, mặc định 12)
       lưu vào storage, tạo Asset(role=UNCLASSIFIED, origin=UPLOADED, classifiedBy=null)
       một link chết -> ghi vào failedCodes, KHÔNG làm sập cả lô
       sinh viên đã có ảnh (origin=UPLOADED bất kỳ role nào) -> bỏ qua, không tải lại
```

Vì sinh viên đã có ảnh luôn được bỏ qua, gọi lại `importExternal` nhiều lần là an toàn và chỉ tải bù phần còn thiếu — đây là cách vận hành "thử lại" khi có ảnh lỗi, không cần thêm màn hình riêng. Giao diện báo rõ số ảnh tải được/lỗi sau mỗi lần nhập và gợi ý bấm lại khi có lỗi.

Đã kiểm chứng bằng dữ liệu thật (16/07/2026): nhập 1 sinh viên ngành ít hồ sơ nhất, `photos.downloaded: 1`, và sinh viên đó xuất hiện ngay trong hàng chờ Ghép áo (`needs_label: 1`) — ảnh đã thật sự nằm trong storage do hệ thống kiểm soát, không còn là văn bản URL sẽ chết. Chốt bằng `npm run test:photos` (giả lập link sống/chết, không gọi API thật) và bài test `npm run test:student-api` đã cập nhật để không còn coi `khoa` là tên khoa (mục 19 phía trên).

### Key cố định và phân trang (16/07/2026)

Trường cấp thêm một key cố định cho API sinh viên, giải quyết đúng rủi ro "JWT chỉ sống 60 phút" từng ghi ở đây. Đo thực nghiệm trước khi đổi code (không đoán từ tên field):

- **Xác thực:** API chấp nhận cả JWT qua `Authorization: Bearer` lẫn key cố định qua `X-API-Key`. `ExternalStudentApiClient` tự nhận diện: giá trị có đúng 3 phần cách nhau bằng dấu chấm (dạng JWT) thì gửi qua `Authorization`, ngược lại gửi nguyên văn qua `X-API-Key`. Không cần biến môi trường riêng — `STUDENT_API_ENDPOINT_KEY` nhận cả hai dạng.
- **Phân trang mới xuất hiện ở phía API** (trước đây một lần gọi trả toàn bộ 3.495 bản ghi): mặc định `page_size=15` nếu không truyền tham số, tối đa `page_size=200` dù xin cao hơn, `page` bắt đầu từ 0. **Đây là thay đổi âm thầm nguy hiểm nhất trong tất cả các phát hiện ở mục này** — nếu không phát hiện, `list()` sẽ chỉ lấy được 15/3.495 hồ sơ mà không có lỗi nào báo, vì response vẫn `success: true` với cấu trúc hợp lệ. `ExternalStudentApiClient.list()` giờ tự gọi lặp theo `page`/`page_size=200` cho tới khi đủ `total` mà server báo, giới hạn 50 trang (đủ 10.000 bản ghi) để tránh vòng lặp vô hạn nếu `total` sai.

Kiểm chứng bằng dữ liệu thật qua chính server đang chạy: `GET .../students/external/preview` trả `summary.total: 3495` (không còn kẹt ở 15), 44 nhóm ngành, lấy đủ dữ liệu qua 18 trang trong 3,6 giây. Chốt hành vi bằng `npm run test:student-api` (mock cả ba trường hợp: tách JWT đúng, key cố định gửi đúng header, phân trang lấy đủ 250 bản ghi giả qua 2 trang không trùng lặp) — không phụ thuộc API thật nên chạy được trong CI.

### Rủi ro còn lại của API sinh viên

- **API trả về cả `otp_code`, `otp_expires_at`, `otp_attempts`** (73/3.495 hồ sơ có OTP còn hiệu lực). Backend banner không đọc các field này nên không lưu, nhưng đây là dữ liệu nhạy cảm đang lộ cho bất kỳ ai cầm token — cần báo cho nhóm vận hành API.
- Trường `photo_supplement_used` mới xuất hiện trong response, chưa rõ ý nghĩa nghiệp vụ và chưa được đọc — theo dõi nếu API tài liệu hóa thêm.
