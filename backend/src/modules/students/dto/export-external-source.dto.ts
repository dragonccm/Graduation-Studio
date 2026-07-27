import { ArrayMaxSize, ArrayMinSize, IsArray, IsString } from "class-validator";

/** Phạm vi ngành đã được người vận hành chọn để tải ảnh nguồn. */
export class ExportExternalSourceDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @IsString({ each: true })
  majors!: string[];
}
