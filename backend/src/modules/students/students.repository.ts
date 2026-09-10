import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../common/prisma.service";
import { Prisma } from "@prisma/client";
import { StudentInputDto } from "./dto/import-students.dto";
import type { ExternalStudentRecord } from "./external-student-api.types";

@Injectable()
export class StudentsRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  campaignExists(campaignId: string) {
    return this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { id: true },
    });
  }

  async upsertChunk(
    campaignId: string,
    source: string,
    students: StudentInputDto[],
  ) {
    const confirmedAt = new Date();
    await this.prisma.$transaction(
      students.map((student) =>
        this.prisma.student.upsert({
          where: {
            campaignId_studentCode: {
              campaignId,
              studentCode: student.studentCode,
            },
          },
          create: {
            campaignId,
            studentCode: student.studentCode,
            fullName: student.fullName,
            className: student.className,
            blouseFileName: student.blouseFileName,
            graduationFileName: student.graduationFileName,
            externalRecordId: student.externalRecordId,
            faculty: student.faculty,
            cohortYear: student.cohortYear,
            major: student.major,
            ceremonyYear: student.ceremonyYear,
            attending: student.attending,
            registrationStatus: student.registrationStatus,
            photoUrl: student.photoUrl,
            photoEditPreference: student.photoEditPreference,
            recordSource: student.recordSource,
            consentConfirmedAt: student.consentConfirmed ? confirmedAt : null,
            consentSource: student.consentConfirmed ? source : null,
          },
          update: {
            fullName: student.fullName,
            className: student.className,
            blouseFileName: student.blouseFileName,
            graduationFileName: student.graduationFileName,
            externalRecordId: student.externalRecordId,
            faculty: student.faculty,
            cohortYear: student.cohortYear,
            major: student.major,
            ceremonyYear: student.ceremonyYear,
            attending: student.attending,
            registrationStatus: student.registrationStatus,
            photoUrl: student.photoUrl,
            photoEditPreference: student.photoEditPreference,
            recordSource: student.recordSource,
            consentConfirmedAt: student.consentConfirmed ? confirmedAt : null,
            consentSource: student.consentConfirmed ? source : null,
          },
        }),
      ),
    );
  }

  findByCodes(campaignId: string, codes: string[]) {
    return this.prisma.student.findMany({
      where: { campaignId, studentCode: { in: codes } },
      orderBy: { studentCode: "asc" },
    });
  }

  /** Lưu phạm vi AI theo campaign trên server; thay thế hoàn toàn lựa chọn cũ. */
  async replaceGraduationAiScope(campaignId: string, studentCodes: string[]) {
    await this.prisma.$transaction([
      this.prisma.student.updateMany({
        where: { campaignId },
        data: { graduationAiSelected: false },
      }),
      this.prisma.student.updateMany({
        where: { campaignId, studentCode: { in: studentCodes } },
        data: { graduationAiSelected: true },
      }),
    ]);
  }

  async storeSourceSnapshots(
    campaignId: string,
    students: ExternalStudentRecord[],
  ) {
    await this.prisma.$transaction(
      students.map((student) =>
        this.prisma.student.updateMany({
          where: { campaignId, studentCode: student.studentCode },
          data: {
            sourceData: JSON.parse(JSON.stringify(student)) as Prisma.InputJsonValue,
          },
        }),
      ),
    );
  }

  /** Mã sinh viên đã nhập vào đợt, để lần nhập sau lấy đúng người kế tiếp. */
  async findExistingCodes(campaignId: string) {
    const rows = await this.prisma.student.findMany({
      where: { campaignId },
      select: { studentCode: true },
    });
    return new Set(rows.map((row) => row.studentCode));
  }

  async list(campaignId: string, page: number, pageSize: number) {
    const where = { campaignId };
    const [total, items] = await this.prisma.$transaction([
      this.prisma.student.count({ where }),
      this.prisma.student.findMany({
        where,
        orderBy: { studentCode: "asc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { assets: { select: { role: true } } },
      }),
    ]);
    return { total, page, pageSize, items };
  }

  listForStandardizedExport(campaignId: string) {
    return this.prisma.student.findMany({
      where: { campaignId },
      orderBy: [{ className: "asc" }, { studentCode: "asc" }],
      include: {
        assets: {
          where: { origin: "UPLOADED" },
          select: { path: true },
          orderBy: { createdAt: "asc" },
        },
        jobs: {
          where: { slot: "BANNER" },
          select: { status: true, attempt: true, mediaId: true, error: true },
          orderBy: { updatedAt: "desc" },
          take: 1,
        },
      },
    });
  }
}
