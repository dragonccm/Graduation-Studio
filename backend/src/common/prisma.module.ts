import { Global, Module } from "@nestjs/common";
import { CampaignLockService } from "./campaign-lock.service";
import { PrismaService } from "./prisma.service";

@Global()
@Module({
  providers: [PrismaService, CampaignLockService],
  exports: [PrismaService, CampaignLockService],
})
export class PrismaModule {}
