import { Type } from "class-transformer";
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from "class-validator";
import { OUTFIT_STATES, type OutfitState } from "../outfit.types";

export class ListOutfitsDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsIn(OUTFIT_STATES)
  state?: OutfitState;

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
