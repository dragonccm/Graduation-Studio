import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { StudentsController } from "./students.controller";
import { StudentsRepository } from "./students.repository";
import { StudentsService } from "./students.service";
import { ExternalStudentApiClient } from "./external-student-api.client";
import { StudentPhotoImportService } from "./student-photo-import.service";

@Module({
  imports: [AuditModule],
  controllers: [StudentsController],
  providers: [
    StudentsRepository,
    StudentsService,
    ExternalStudentApiClient,
    StudentPhotoImportService,
  ],
  exports: [StudentsService, ExternalStudentApiClient],
})
export class StudentsModule {}
