import { Type } from "class-transformer";
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";

export class ListExternalStudentsDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 50;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  /** Danh sách khóa ngành, phân cách bằng dấu phẩy — dùng khi xuất phạm vi đã chọn. */
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  majors?: string;

  @IsOptional()
  @IsIn(["true", "false"])
  eligibleOnly?: string;

  /** Lọc theo đợt đăng ký (period_id) */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  periodId?: string;
}
