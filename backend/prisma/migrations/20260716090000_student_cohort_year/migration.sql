-- API sinh viên trả field tên `khoa` nhưng nội dung là năm khóa (2022, 2021...),
-- không phải tên khoa; API không có field nào chứa tên khoa. Trước đây giá trị
-- này bị ghi vào cột faculty, làm cột đó mang dữ liệu sai nghĩa.
ALTER TABLE "Student" ADD COLUMN "cohortYear" INTEGER;

-- Chuyển các giá trị 4 chữ số đang nằm nhầm trong faculty về đúng cột của nó.
UPDATE "Student"
SET "cohortYear" = CAST("faculty" AS INTEGER), "faculty" = NULL
WHERE "faculty" ~ '^[0-9]{4}$';

-- Lọc/thống kê theo ngành là thao tác thường xuyên của bước nhập danh sách.
CREATE INDEX "Student_campaignId_major_idx" ON "Student"("campaignId", "major");
