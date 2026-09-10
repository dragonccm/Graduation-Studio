import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { BatchesModule } from "../batches/batches.module";
import { ReviewsController } from "./reviews.controller";
import { BannerComparisonService } from "./banner-comparison.service";
import { PromptRefinerService } from "./prompt-refiner.service";
import { ReviewsRepository } from "./reviews.repository";
import { ReviewsService } from "./reviews.service";

@Module({
  imports: [
    BullModule.registerQueue({ name: "image-generation" }),
    BullModule.registerQueue({ name: "cutout" }),
    // Duyệt đạt ảnh ghép sẽ nhờ BatchesService tạo banner cho riêng người đó.
    BatchesModule,
  ],
  controllers: [ReviewsController],
  providers: [
    ReviewsRepository,
    ReviewsService,
    BannerComparisonService,
    PromptRefinerService,
  ],
})
export class ReviewsModule {}
