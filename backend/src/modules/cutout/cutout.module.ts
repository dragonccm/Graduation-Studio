import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import { PrismaModule } from "../../common/prisma.module";
import { StorageModule } from "../../common/storage/storage.module";
import { AuditModule } from "../audit/audit.module";
import { CutoutProcessor } from "./cutout.processor";
import { CutoutService } from "./cutout.service";
import { QwenCutoutEvaluatorService } from "./qwen-cutout-evaluator.service";

@Module({
  imports: [
    PrismaModule,
    StorageModule,
    AuditModule,
    BullModule.registerQueue({ name: "cutout" }),
  ],
  providers: [CutoutService, CutoutProcessor, QwenCutoutEvaluatorService],
  exports: [CutoutService, QwenCutoutEvaluatorService, BullModule],
})
export class CutoutModule {}
