import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import { PrismaModule } from "../../common/prisma.module";
import { StudentsModule } from "../students/students.module";
import { ManualOutfitClassifier } from "./classifier/manual-outfit.classifier";
import { OpenAiCompatibleOutfitClassifier } from "./classifier/openai-compatible-outfit.classifier";
import { OutfitClassifierFactory } from "./classifier/outfit-classifier.factory";
import { OutfitsController } from "./outfits.controller";
import { OutfitsRepository } from "./outfits.repository";
import { OutfitsService } from "./outfits.service";

@Module({
  imports: [
    PrismaModule,
    StudentsModule,
    BullModule.registerQueue({ name: "image-generation" }),
  ],
  controllers: [OutfitsController],
  providers: [
    OutfitsRepository,
    OutfitsService,
    OpenAiCompatibleOutfitClassifier,
    ManualOutfitClassifier,
    OutfitClassifierFactory,
  ],
})
export class OutfitsModule {}
