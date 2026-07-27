import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import { UserRole } from "@prisma/client";
import type { FastifyRequest } from "fastify";
import { Roles } from "../auth/auth.decorators";
import type { AuthUser } from "../auth/auth.types";
import { ListReviewsDto } from "./dto/list-reviews.dto";
import { ClaimReviewDto, ReviewDecisionDto } from "./dto/review-decision.dto";
import { ReviewsService } from "./reviews.service";

@Controller()
@Roles(UserRole.ADMIN, UserRole.OPERATOR, UserRole.REVIEWER)
export class ReviewsController {
  constructor(
    @Inject(ReviewsService) private readonly reviews: ReviewsService,
  ) {}

  @Get("campaigns/:campaignId/reviews")
  list(
    @Param("campaignId") campaignId: string,
    @Query() query: ListReviewsDto,
    @Req() request: FastifyRequest & { user: AuthUser },
  ) {
    return this.reviews.list(campaignId, { ...query, reviewer: request.user.name });
  }

  @Post("reviews/:id/claim")
  claim(@Param("id") id: string, @Body() dto: ClaimReviewDto, @Req() request: FastifyRequest & { user: AuthUser }) {
    return this.reviews.claim(id, { ...dto, reviewer: request.user.name });
  }

  @Post("reviews/:id/analyze")
  analyzeBanner(@Param("id") id: string, @Req() request: FastifyRequest & { user: AuthUser }) {
    return this.reviews.analyzeBanner(id, request.user.name);
  }

  @Post("reviews/:id/reopen")
  reopenApprovedBanner(@Param("id") id: string, @Req() request: FastifyRequest & { user: AuthUser }) {
    return this.reviews.reopenApprovedBanner(id, request.user.name);
  }

  @Post("reviews/:id/decision")
  decide(@Param("id") id: string, @Body() dto: ReviewDecisionDto, @Req() request: FastifyRequest & { user: AuthUser }) {
    return this.reviews.decide(id, { ...dto, reviewer: request.user.name });
  }

  @Post("reviews/:id/manual-output")
  async manualUpload(
    @Param("id") id: string,
    @Req() request: FastifyRequest & { user: AuthUser },
  ) {
    return this.reviews.replaceWithManualUpload(
      id,
      await request.file(),
      request.user.name,
    );
  }
}
