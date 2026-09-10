import { Controller, Get, Inject, Param, Post, Query } from "@nestjs/common";
import { BatchesService } from "./batches.service";
import { BatchKind, UserRole } from "@prisma/client";
import { Roles } from "../auth/auth.decorators";

@Controller()
export class BatchesController {
  constructor(
    @Inject(BatchesService) private readonly batches: BatchesService,
  ) {}

  @Post("campaigns/:campaignId/batches")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR)
  prepare(@Param("campaignId") campaignId: string) {
    return this.batches.prepare(campaignId);
  }

  @Get("campaigns/:campaignId/batches")
  list(@Param("campaignId") campaignId: string, @Query("kind") kind?: string) {
    return this.batches.list(
      campaignId,
      kind?.toUpperCase() === BatchKind.BANNER ? BatchKind.BANNER : BatchKind.OUTFIT,
    );
  }

  @Post("campaigns/:campaignId/batches/sync-new")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR)
  syncNew(@Param("campaignId") campaignId: string) {
    return this.batches.syncNewStudentsIntoRunningBatches(campaignId);
  }

  @Post("campaigns/:campaignId/batches/start")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR)
  startAll(
    @Param("campaignId") campaignId: string,
    @Query("kind") kind?: string,
  ) {
    return this.batches.startAll(
      campaignId,
      kind?.toUpperCase() === BatchKind.BANNER
        ? BatchKind.BANNER
        : BatchKind.OUTFIT,
    );
  }

  @Post("batches/:id/start")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR)
  start(@Param("id") id: string) {
    return this.batches.start(id);
  }

  @Post("batches/:id/pause")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR)
  pause(@Param("id") id: string) {
    return this.batches.pause(id);
  }

  @Post("batches/:id/resume")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR)
  resume(@Param("id") id: string) {
    return this.batches.resume(id);
  }
}
