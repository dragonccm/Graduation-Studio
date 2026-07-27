import { IsIn, IsNotEmpty, IsString, MaxLength } from "class-validator";

export class CreateCampaignDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  name!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  faculty!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  prompt!: string;

  @IsIn(["3:4", "4:3", "1:1"])
  aspectRatio!: string;
}
