import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Patch,
  Post,
} from "@nestjs/common";
import { CampaignsService } from "./campaigns.service";
import { CreateCampaignDto } from "./dto/create-campaign.dto";
import { UserRole } from "@prisma/client";
import { Roles } from "../auth/auth.decorators";

@Controller("campaigns")
export class CampaignsController {
  constructor(
    @Inject(CampaignsService) private readonly campaigns: CampaignsService,
  ) {}

  @Post()
  @Roles(UserRole.ADMIN, UserRole.OPERATOR)
  create(@Body() dto: CreateCampaignDto) {
    return this.campaigns.create(dto);
  }

  @Patch(":id")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR)
  update(@Param("id") id: string, @Body() dto: CreateCampaignDto) {
    return this.campaigns.update(id, dto);
  }

  @Get()
  list() {
    return this.campaigns.list();
  }

  /**
   * Prompt mặc định do trường cung cấp. Đặt ở backend để prompt và thứ tự ảnh
   * mà worker gửi đi luôn khớp nhau — hai thứ này phải sửa cùng lúc.
   */
  @Get("default-prompts")
  defaultPrompts() {
    return this.campaigns.defaultPrompts();
  }

  @Get(":id")
  get(@Param("id") id: string) {
    return this.campaigns.get(id);
  }

  @Delete(":id")
  @Roles(UserRole.ADMIN)
  delete(@Param("id") id: string) {
    return this.campaigns.delete(id);
  }
}
