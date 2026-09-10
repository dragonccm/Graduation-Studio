import type { FastifyRequest } from "fastify";
import { Controller, Get, Inject, Param, Post, Req } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { Roles } from "../auth/auth.decorators";
import { LedRepairService } from "./led-repair.service";

@Controller("led-repair")
@Roles(UserRole.ADMIN, UserRole.OPERATOR)
export class LedRepairController {
  constructor(@Inject(LedRepairService) private readonly service: LedRepairService) {}

  @Post("zip")
  uploadZip(@Req() request: FastifyRequest) {
    return this.service.uploadZip(request);
  }

  @Get("runs")
  listRuns() {
    return this.service.listRuns();
  }

  @Get("runs/:id")
  getRun(@Param("id") id: string) {
    return this.service.getRun(id);
  }
}
