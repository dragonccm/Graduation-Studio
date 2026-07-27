import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { UserRole } from "@prisma/client";
import type { FastifyReply, FastifyRequest } from "fastify";
import { Roles } from "../auth/auth.decorators";
import type { AuthUser } from "../auth/auth.types";
import { ListOutfitsDto } from "./dto/list-outfits.dto";
import { SetOutfitLabelDto } from "./dto/set-outfit-label.dto";
import { PrepareOutfitsDto } from "./dto/prepare-outfits.dto";
import { OutfitsService } from "./outfits.service";

@Controller()
@Roles(UserRole.ADMIN, UserRole.OPERATOR)
export class OutfitsController {
  constructor(
    @Inject(OutfitsService) private readonly outfits: OutfitsService,
  ) {}

  @Get("campaigns/:campaignId/outfits/overview")
  overview(@Param("campaignId") campaignId: string) {
    return this.outfits.overview(campaignId);
  }

  @Get("campaigns/:campaignId/outfits")
  list(
    @Param("campaignId") campaignId: string,
    @Query() query: ListOutfitsDto,
  ) {
    return this.outfits.list(campaignId, query);
  }

  @Post("campaigns/:campaignId/outfits/classify")
  classify(
    @Param("campaignId") campaignId: string,
    @Req() request: FastifyRequest & { user: AuthUser },
  ) {
    return this.outfits.classify(campaignId, request.user.name);
  }

  @Patch("outfits/photos/:assetId/label")
  setLabel(
    @Param("assetId") assetId: string,
    @Body() dto: SetOutfitLabelDto,
    @Req() request: FastifyRequest & { user: AuthUser },
  ) {
    return this.outfits.setLabel(assetId, dto, request.user.name);
  }

  @Get("outfits/photos/:assetId/thumbnail")
  async thumbnail(
    @Param("assetId") assetId: string,
    @Res() reply: FastifyReply,
  ) {
    const image = await this.outfits.thumbnail(assetId);
    return reply
      .header("content-type", "image/jpeg")
      .header("cache-control", "private, max-age=86400")
      .send(image);
  }

  @Post("campaigns/:campaignId/outfits/prepare")
  prepare(
    @Param("campaignId") campaignId: string,
    @Body() dto: PrepareOutfitsDto,
    @Req() request: FastifyRequest & { user: AuthUser },
  ) {
    return this.outfits.prepare(campaignId, request.user.name, dto?.studentIds);
  }

  @Post("campaigns/:campaignId/outfits/graduation/prepare")
  prepareGraduation(
    @Param("campaignId") campaignId: string,
    @Body() dto: PrepareOutfitsDto,
    @Req() request: FastifyRequest & { user: AuthUser },
  ) {
    return this.outfits.prepareGraduation(campaignId, request.user.name, dto?.studentIds);
  }

  /** Nạp thêm SV mới từ API vào đợt lễ phục này rồi tạo ảnh cho họ luôn. */
  @Post("campaigns/:campaignId/outfits/graduation/sync-new")
  syncNewGraduation(
    @Param("campaignId") campaignId: string,
    @Req() request: FastifyRequest & { user: AuthUser },
  ) {
    return this.outfits.syncNewGraduationStudents(campaignId, request.user.name);
  }

  /** Đưa ảnh gốc của các sinh viên chưa có ảnh ghép thẳng qua hàng duyệt. */
  @Post("campaigns/:campaignId/outfits/graduation/use-original")
  useOriginalForPending(
    @Param("campaignId") campaignId: string,
    @Req() request: FastifyRequest & { user: AuthUser },
  ) {
    return this.outfits.useOriginalForPending(campaignId, request.user.name);
  }
}
