import { Module } from "@nestjs/common";
import { StudentsModule } from "../students/students.module";
import { ExportsController } from "./exports.controller";
import { GraduationUploadController } from "./graduation-upload.controller";
import { ExportsService } from "./exports.service";

@Module({
  imports: [StudentsModule],
  controllers: [ExportsController, GraduationUploadController],
  providers: [ExportsService],
})
export class ExportsModule {}
