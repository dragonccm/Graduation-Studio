import { Type } from "class-transformer";
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
} from "class-validator";

export class ListReviewsDto {
  @IsString()
  @IsNotEmpty()
  reviewer!: string;

  @IsOptional()
  @IsString()
  className?: string;

  @IsOptional()
  @IsIn(["quick", "detailed", "approved"])
  tier: "quick" | "detailed" | "approved" = "quick";

  /** Hàng duyệt ảnh ghép áo tách khỏi hàng duyệt banner. */
  @IsOptional()
  @IsIn(["banner", "outfit"])
  kind: "banner" | "outfit" = "outfit";

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 50;
}
