import { ReviewDecision } from "@prisma/client";
import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from "class-validator";

export class ReviewDecisionDto {
  @IsEnum(ReviewDecision)
  decision!: ReviewDecision;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  reviewer!: string;

  // Không giới hạn độ dài: ghi chú tạo lại có thể là cả một prompt sửa dài, sẽ
  // được Gemma hòa giải với prompt gốc trước khi tạo lại.
  @IsOptional()
  @IsString()
  reason?: string;

  /**
   * Chỉ dùng khi duyệt đạt ảnh ghép lễ phục: lấy thẳng ảnh gốc sinh viên làm ảnh
   * nguồn thay cho ảnh AI (khi ảnh sinh viên đã chuẩn sẵn, không cần ghép lại).
   */
  @IsOptional()
  @IsBoolean()
  useOriginal?: boolean;
}

export class ClaimReviewDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  reviewer!: string;
}
