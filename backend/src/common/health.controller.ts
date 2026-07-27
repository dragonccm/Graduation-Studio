import { Controller, Get, Inject } from "@nestjs/common";
import { PrismaService } from "./prisma.service";
import { StorageService } from "./storage/storage.service";
import { Public } from "../modules/auth/auth.decorators";

@Controller("health")
export class HealthController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(StorageService) private readonly storage: StorageService,
  ) {}

  @Get()
  @Public()
  async status() {
    const [, storage] = await Promise.all([
      this.prisma.$queryRaw`SELECT 1`,
      this.storage.check(),
    ]);
    return {
      status: "ok",
      service: "graduation-banner-api",
      checks: { database: "ok", storage },
      timestamp: new Date().toISOString(),
    };
  }
}
