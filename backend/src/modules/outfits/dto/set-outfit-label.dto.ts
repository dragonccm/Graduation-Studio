import { AssetRole } from "@prisma/client";
import { IsIn } from "class-validator";
import { CLASSIFIABLE_ROLES } from "../outfit.types";

export class SetOutfitLabelDto {
  // TEMPLATE không nằm trong danh sách: ảnh mẫu của đợt không phải ảnh nguồn
  // của sinh viên nên không gán nhãn áo được.
  @IsIn(CLASSIFIABLE_ROLES)
  role!: AssetRole;
}
