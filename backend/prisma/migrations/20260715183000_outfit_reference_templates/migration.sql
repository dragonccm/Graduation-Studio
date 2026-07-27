-- Ghép áo cần ảnh mẫu áo thật của trường làm tham chiếu, không thể tả bằng lời:
-- mỗi đợt tải lên một ảnh mẫu áo blouse và một ảnh mẫu lễ phục, bên cạnh ảnh
-- mẫu thành phẩm (TEMPLATE) đã có. Xem plan.md mục 18.
ALTER TYPE "AssetRole" ADD VALUE IF NOT EXISTS 'BLOUSE_TEMPLATE';
ALTER TYPE "AssetRole" ADD VALUE IF NOT EXISTS 'GRADUATION_TEMPLATE';
