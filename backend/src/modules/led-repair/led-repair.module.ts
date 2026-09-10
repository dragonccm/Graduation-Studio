import { Module } from "@nestjs/common";
import { LedRepairController } from "./led-repair.controller";
import { LedRepairService } from "./led-repair.service";
import { GenerationsModule } from "../generations/generations.module";

@Module({ imports: [GenerationsModule], controllers: [LedRepairController], providers: [LedRepairService] })
export class LedRepairModule {}
