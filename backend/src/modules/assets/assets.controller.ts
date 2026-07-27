import type { FastifyRequest } from "fastify";
import { Controller, Get, Inject, Param, Post, Req } from "@nestjs/common";
import { AssetsService } from "./assets.service";
import { UserRole } from "@prisma/client";
import { Roles } from "../auth/auth.decorators";

@Controller("campaigns/:campaignId/assets")
@Roles(UserRole.ADMIN, UserRole.OPERATOR)
export class AssetsController {
  constructor(@Inject(AssetsService) private readonly assets: AssetsService) {}

  @Get("templates")
  listTemplates(@Param("campaignId") campaignId: string) {
    return this.assets.listTemplates(campaignId);
  }

  // "templates/:role" nằm trước ":role" và có nhiều đoạn hơn nên không bị
  // route ảnh sinh viên nuốt mất.
  @Post("templates/:role")
  async templateByRole(
    @Param("campaignId") campaignId: string,
    @Param("role") role: string,
    @Req() request: FastifyRequest,
  ) {
    return this.assets.uploadTemplate(campaignId, role, await request.file());
  }

  /** Đường gọi cũ cho ảnh mẫu thành phẩm, giữ lại để không gãy client hiện có. */
  @Post("template")
  async template(
    @Param("campaignId") campaignId: string,
    @Req() request: FastifyRequest,
  ) {
    return this.assets.uploadTemplate(
      campaignId,
      "template",
      await request.file(),
    );
  }

  @Post(":role")
  studentFiles(
    @Param("campaignId") campaignId: string,
    @Param("role") role: string,
    @Req() request: FastifyRequest,
  ) {
    return this.assets.uploadStudentFiles(campaignId, role, request.files());
  }
}
