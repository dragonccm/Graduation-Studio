import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { StudentsModule } from "../students/students.module";
import { BatchesController } from "./batches.controller";
import { BatchesRepository } from "./batches.repository";
import { BatchesService } from "./batches.service";

@Module({
  imports: [BullModule.registerQueue({ name: "image-generation" }), StudentsModule],
  controllers: [BatchesController],
  providers: [BatchesRepository, BatchesService],
  exports: [BatchesService],
})
export class BatchesModule {}
