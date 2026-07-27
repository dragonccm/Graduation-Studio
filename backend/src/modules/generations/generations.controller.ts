import { Controller, Get, Inject, Param, Post, Query } from "@nestjs/common";
import { GenerationsService } from "./generations.service";
import { GenerationRecoveryService } from "./generation-recovery.service";
import { UserRole } from "@prisma/client";
import { Roles } from "../auth/auth.decorators";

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
}
