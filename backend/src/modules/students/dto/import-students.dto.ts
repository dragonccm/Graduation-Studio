import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from "class-validator";

export class StudentInputDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  studentCode!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(180)
  fullName!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  className!: string;

  @IsBoolean()
  consentConfirmed!: boolean;

  // Tùy chọn: sinh viên có thể chỉ nộp một ảnh, hoặc ảnh được khớp theo mã sinh
  // viên thay vì theo tên file. Vai còn thiếu do bước Ghép áo xử lý.
  @IsOptional()
  @IsString()
  @MaxLength(255)
  blouseFileName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  graduationFileName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  externalRecordId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  faculty?: string;

  /** Năm khóa. API trả ở field tên `khoa`, không phải tên khoa. */
  @IsOptional()
  @IsInt()
  cohortYear?: number;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  major?: string;

  @IsOptional()
  @IsInt()
  ceremonyYear?: number;

  @IsOptional()
  @IsBoolean()
  attending?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  registrationStatus?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  photoUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  photoEditPreference?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  recordSource?: string;
}

export class ImportStudentsDto {
  @ArrayMinSize(1)
  @ArrayMaxSize(3000)
  @ValidateNested({ each: true })
  @Type(() => StudentInputDto)
  students!: StudentInputDto[];

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  consentSource!: string;
}
