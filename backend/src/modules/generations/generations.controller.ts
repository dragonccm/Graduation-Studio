import { Body, Controller, Get, Inject, Param, Post, Query } from "@nestjs/common";
import { GenerationsService } from "./generations.service";
import { GenerationRecoveryService } from "./generation-recovery.service";
import { UserRole } from "@prisma/client";
import { Roles } from "../auth/auth.decorators";

import { CutoutOptions } from "../cutout/cutout.service";

@Controller("generations")
export class GenerationsController {
  constructor(
    @Inject(GenerationsService)
    private readonly generations: GenerationsService,
    @Inject(GenerationRecoveryService)
    private readonly recovery: GenerationRecoveryService,
  ) {}

  @Post("recover")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR)
  recover(@Query("campaignId") campaignId?: string) {
    return this.recovery.recover({ includeFailed: true, campaignId });
  }

  @Get(":id")
  findOne(@Param("id") id: string) {
    return this.generations.findOne(id);
  }

  @Post(":id/cutout/retry")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR, UserRole.REVIEWER)
  retryCutout(@Param("id") id: string) {
    return this.generations.retryCutout(id);
  }

  @Post(":id/cutout/evaluate")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR, UserRole.REVIEWER)
  evaluateCutout(@Param("id") id: string) {
    return this.generations.evaluateCutout(id);
  }

  @Post(":id/cutout/retry-custom")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR, UserRole.REVIEWER)
  retryCutoutCustom(
    @Param("id") id: string,
    @Body() options?: CutoutOptions,
  ) {
    return this.generations.retryCutout(id, options);
  }

  @Post(":id/cutout/save-direct")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR, UserRole.REVIEWER)
  saveCutoutDirectly(
    @Param("id") id: string,
    @Body("imageBase64") imageBase64: string,
  ) {
    return this.generations.saveCutoutDirectly(id, imageBase64);
  }

  @Post("assets/:assetId/cutout/evaluate")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR, UserRole.REVIEWER)
  evaluateSourceCutout(@Param("assetId") assetId: string) {
    return this.generations.evaluateSourceCutout(assetId);
  }

  @Post("assets/:assetId/cutout/retry")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR, UserRole.REVIEWER)
  retrySourceCutout(
    @Param("assetId") assetId: string,
    @Body() options?: CutoutOptions,
  ) {
    return this.generations.retrySourceCutout(assetId, options);
  }

  @Post("assets/:assetId/cutout/save-direct")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR, UserRole.REVIEWER)
  saveSourceCutoutDirectly(
    @Param("assetId") assetId: string,
    @Body("imageBase64") imageBase64: string,
  ) {
    return this.generations.saveSourceCutoutDirectly(assetId, imageBase64);
  }

  @Post("cutout/prepare")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR)
  prepareCutouts(@Query("campaignId") campaignId: string) {
    return this.generations.prepareCampaignCutouts(campaignId);
  }

  @Get("cutout/status")
  status(@Query("campaignId") campaignId: string) {
    return this.generations.cutoutStatus(campaignId);
  }

  @Get("cutout/review")
  reviewList(@Query("campaignId") campaignId: string, @Query("page") page?: string, @Query("pageSize") pageSize?: string) {
    return this.generations.listSourceCutouts(campaignId, Number(page) || 1, Math.min(5000, Number(pageSize) || 24));
  }

  @Post("cutout/queue-student")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR)
  queueStudent(
    @Body("campaignId") campaignId: string,
    @Body("studentCode") studentCode: string,
  ) {
    return this.generations.queueStudentForOutfit(campaignId, studentCode);
  }
}
