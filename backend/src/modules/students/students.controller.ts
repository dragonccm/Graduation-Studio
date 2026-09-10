import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import { ImportExternalStudentsDto } from "./dto/import-external-students.dto";
import { ExportExternalSourceDto } from "./dto/export-external-source.dto";
import { ImportStudentsDto } from "./dto/import-students.dto";
import { ListStudentsDto } from "./dto/list-students.dto";
import { ListExternalStudentsDto } from "./dto/list-external-students.dto";
import { StudentsService } from "./students.service";
import { UserRole } from "@prisma/client";
import { Roles } from "../auth/auth.decorators";

@Controller("campaigns/:campaignId/students")
export class StudentsController {
  constructor(
    @Inject(StudentsService) private readonly students: StudentsService,
  ) {}

  /**
   * Nhập trực tiếp bằng JSON. Không phải đường nhập của giao diện (giao diện chỉ
   * lấy từ API sinh viên), nhưng giữ lại làm API lập trình và đường seed dữ liệu
   * cho smoke test.
   */
  @Post("import")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR)
  import(
    @Param("campaignId") campaignId: string,
    @Body() dto: ImportStudentsDto,
  ) {
    return this.students.import(campaignId, dto);
  }

  @Get("external")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR)
  listExternal(
    @Param("campaignId") campaignId: string,
    @Query() query: ListExternalStudentsDto,
  ) {
    return this.students.listExternal(campaignId, query);
  }

  @Post("external/import")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR)
  importExternal(
    @Param("campaignId") campaignId: string,
    @Body() dto: ImportExternalStudentsDto,
  ) {
    return this.students.importExternal(campaignId, dto);
  }

  @Post("external/source-package")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR)
  sourcePackage(
    @Param("campaignId") campaignId: string,
    @Body() dto: ExportExternalSourceDto,
  ) {
    return this.students.createExternalSourcePackage(
      campaignId,
      dto.majors,
      dto.periodId,
    );
  }

  /** ZIP đối soát: giữ mọi hồ sơ API, chỉ kèm file cho hồ sơ có ảnh. */
  @Post("external/full-source-package")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR)
  fullSourcePackage(
    @Param("campaignId") campaignId: string,
    @Query("periodId") periodId?: string,
  ) {
    return this.students.createFullExternalSourcePackage(campaignId, periodId);
  }

  @Post("standardized-export")
  @Roles(UserRole.ADMIN, UserRole.OPERATOR)
  standardizedExport(@Param("campaignId") campaignId: string) {
    return this.students.createStandardizedExport(campaignId);
  }

  @Get()
  list(
    @Param("campaignId") campaignId: string,
    @Query() query: ListStudentsDto,
  ) {
    return this.students.list(campaignId, query);
  }
}
