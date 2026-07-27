import { IsNotEmpty, IsString, MaxLength } from "class-validator";

export class CreateGenerationDto {
  @IsString()
  @IsNotEmpty()
  campaignId!: string;

  @IsString()
  @IsNotEmpty()
  studentId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  prompt!: string;
}
