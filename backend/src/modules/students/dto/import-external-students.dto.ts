import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Min,
} from "class-validator";

export class ImportExternalStudentsDto {
  /**
   * Khóa ngành đã chuẩn hóa (xem `majorKey`). Bỏ trống nghĩa là nhập mọi ngành.
   * Danh sách rỗng bị từ chối ở service để tránh im lặng nhập nhầm toàn bộ.
   */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  majors?: string[];

  /**
   * Giới hạn số sinh viên nhập lần này: lấy N người đầu (theo mã sinh viên)
   * trong các ngành đã chọn. Bỏ trống = nhập tất cả. Dùng để chạy PoC vài chục
   * người trước khi mở rộng.
   */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number;

  @IsOptional()
  @IsString()
  periodId?: string;
}
