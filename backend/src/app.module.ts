import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { HealthController } from "./common/health.controller";
import { PrismaModule } from "./common/prisma.module";
import { GenerationsModule } from "./modules/generations/generations.module";
import { StorageModule } from "./common/storage/storage.module";
import { CampaignsModule } from "./modules/campaigns/campaigns.module";
import { StudentsModule } from "./modules/students/students.module";
import { AuditModule } from "./modules/audit/audit.module";
import { AssetsModule } from "./modules/assets/assets.module";
import { BatchesModule } from "./modules/batches/batches.module";
import { ReviewsModule } from "./modules/reviews/reviews.module";
import { ExportsModule } from "./modules/exports/exports.module";
import { AuthModule } from "./modules/auth/auth.module";
import { OutfitsModule } from "./modules/outfits/outfits.module";
import { LedRepairModule } from "./modules/led-repair/led-repair.module";
import { CutoutModule } from "./modules/cutout/cutout.module";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ["../.env", ".env"] }),
    PrismaModule,
    AuthModule,
    StorageModule,
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        connection: {
          url:
            process.env.REDIS_URL ||
            config.get<string>("REDIS_URL") ||
            "redis://192.168.186.233:6379",
        },
      }),
    }),
    GenerationsModule,
    CampaignsModule,
    AuditModule,
    StudentsModule,
    AssetsModule,
    OutfitsModule,
    BatchesModule,
    ReviewsModule,
    ExportsModule,
    LedRepairModule,
    CutoutModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
