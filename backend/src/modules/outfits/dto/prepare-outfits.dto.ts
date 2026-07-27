import { ArrayMaxSize, IsArray, IsOptional, IsString } from "class-validator";

export class PrepareOutfitsDto {
  /** Bỏ trống để ghép mọi hồ sơ phù hợp. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3000)
  @IsString({ each: true })
  studentIds?: string[];
}
