import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import { PrismaModule } from "../../common/prisma.module";
import { GenerationsController } from "./generations.controller";
import { GenerationsProcessor } from "./generations.processor";
import { GenerationsService } from "./generations.service";
import { ImageFxClient } from "./imagefx.client";
import { AutoCheckService } from "./auto-check/auto-check.service";
import { BannerLayoutInspectorService } from "./auto-check/banner-layout-inspector.service";
import { BannerCanvasService } from "./banner-canvas.service";
import { DispatchThrottleService } from "./dispatch-throttle.service";
import { GeminiProvider } from "./providers/gemini.provider";
import { ImageFxProvider } from "./providers/imagefx.provider";
import { ProviderFactory } from "./providers/provider.factory";
import { AntigravityProvider } from "./providers/antigravity.provider";
import { FallbackProvider } from "./providers/fallback.provider";
import { GenerationRecoveryService } from "./generation-recovery.service";
import { CutoutModule } from "../cutout/cutout.module";

@Module({
  imports: [
    PrismaModule,
    BullModule.registerQueue({ name: "image-generation" }),
    BullModule.registerQueue({ name: "cutout" }),
    CutoutModule,
  ],
  controllers: [GenerationsController],
  providers: [
    GenerationsService,
    GenerationsProcessor,
    GenerationRecoveryService,
    ImageFxClient,
    ImageFxProvider,
    AntigravityProvider,
    FallbackProvider,
    GeminiProvider,
    ProviderFactory,
    AutoCheckService,
    BannerLayoutInspectorService,
    BannerCanvasService,
    DispatchThrottleService,
  ],
  exports: [ImageFxClient],
})
export class GenerationsModule {}
