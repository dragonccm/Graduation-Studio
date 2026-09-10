import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ZipArchive } from "archiver";
import { once } from "node:events";
import { StorageService } from "../../common/storage/storage.service";
import { AuditService } from "../audit/audit.service";
import { ImportStudentsDto } from "./dto/import-students.dto";
import { ListStudentsDto } from "./dto/list-students.dto";
import { ListExternalStudentsDto } from "./dto/list-external-students.dto";
import { StudentsRepository } from "./students.repository";
import { ExternalStudentApiClient } from "./external-student-api.client";
import { StudentPhotoImportService } from "./student-photo-import.service";
import { createStandardizedStudentWorkbook } from "../exports/delivery-workbook";
import { ImportExternalStudentsDto } from "./dto/import-external-students.dto";
import {
  canGenerateBanner,
  canPreparePhoto,
  groupMajors,
  majorKey,
  type ExternalStudentRecord,
  type ExternalStudentSummary,
  type RegistrationPeriod,
} from "./external-student-api.types";

@Injectable()
export class StudentsService {
  constructor(
    @Inject(StudentsRepository) private readonly students: StudentsRepository,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ExternalStudentApiClient)
    private readonly externalApi: ExternalStudentApiClient,
    @Inject(StudentPhotoImportService)
    private readonly photoImporter: StudentPhotoImportService,
    @Inject(StorageService) private readonly storage: StorageService,
  ) {}

  async import(campaignId: string, dto: ImportStudentsDto) {
    if (!(await this.students.campaignExists(campaignId)))
      throw new NotFoundException("Không tìm thấy đợt tốt nghiệp.");
    for (let offset = 0; offset < dto.students.length; offset += 100) {
      await this.students.upsertChunk(
        campaignId,
        dto.consentSource,
        dto.students.slice(offset, offset + 100),
      );
    }
    await this.audit.write(
      "system",
      "students.import",
      "campaign",
      campaignId,
      { count: dto.students.length, source: dto.consentSource },
    );
    return {
      count: dto.students.length,
      items: await this.students.findByCodes(
        campaignId,
        dto.students.map((item) => item.studentCode),
      ),
    };
  }

  async importExternal(campaignId: string, dto: ImportExternalStudentsDto) {
    await this.ensureCampaign(campaignId);
    // bypassCache bắt buộc: photoUrl sắp được dùng để tải ảnh ngay bên dưới,
    // và link MinIO hết hạn sau vài phút. Cache 5 phút của danh sách (dùng cho
    // màn hình xem trước) là quá lâu để tin cậy cho việc tải file.
    const { all, eligible, summary, periods } = await this.getExternalCandidates({
      bypassCache: true,
      periodId: dto.periodId,
    });
    const preparable = all.filter(canPreparePhoto);
    if (preparable.length === 0) {
      throw new BadRequestException(
        "API không có sinh viên nào vừa tham dự, có ảnh và cho phép chỉnh sửa ảnh.",
      );
    }
    const matched = this.filterByMajor(
      preparable.filter(canGenerateBanner),
      dto.majors,
    );
    if (matched.length === 0) {
      throw new BadRequestException(
        "Không có sinh viên nào thuộc các ngành đã chọn. Hãy chọn lại ngành cần nhập.",
      );
    }
    // Loại người đã nhập ở lần trước rồi mới áp giới hạn N: nhờ vậy nhập 10
    // người, chạy lại nhập 10 người KẾ TIẾP, không nhập trùng. Sắp theo mã sinh
    // viên để thứ tự ổn định giữa các lần.
    const existingCodes = await this.students.findExistingCodes(campaignId);
    const remaining = preparable
      .filter((student) => !existingCodes.has(student.studentCode))
      .sort((a, b) => a.studentCode.localeCompare(b.studentCode, "vi"));
    if (remaining.length === 0 && matched.length === 0) {
      throw new BadRequestException(
        "Mọi sinh viên thuộc ngành đã chọn đều đã được nhập vào đợt này.",
      );
    }
    const selected = remaining;
    const aiSelected = dto.limit ? matched.slice(0, dto.limit) : matched;
    const skippedByLimit = matched.length - aiSelected.length;
    await this.students.replaceGraduationAiScope(
      campaignId,
      aiSelected.map((student) => student.studentCode),
    );
    const imported = await this.import(campaignId, {
      consentSource:
        "API đăng ký tốt nghiệp: sinh viên cho phép chỉnh sửa ảnh",
      students: selected.map((student) => ({
        studentCode: student.studentCode,
        fullName: student.fullName,
        className: student.className,
        // API chỉ trả một ảnh và không nói ảnh đó là áo gì, nên không khai
        // sẵn tên file cho vai nào cả. Ảnh tải lên khớp theo mã sinh viên, và
        // bước Ghép áo quyết định vai của ảnh đó.
        consentConfirmed: student.photoEditPreference === "allow_edit",
        externalRecordId: student.externalRecordId,
        major: student.major,
        ...(student.cohortYear === null
          ? {}
          : { cohortYear: student.cohortYear }),
        ...(student.ceremonyYear === null
          ? {}
          : { ceremonyYear: student.ceremonyYear }),
        attending: student.attending,
        registrationStatus: student.registrationStatus,
        photoUrl: student.photoUrl,
        photoEditPreference: student.photoEditPreference,
        recordSource: student.recordSource,
      })),
    });
    // Giữ nguyên payload đã map, bao gồm các trường không cần cho việc tạo ảnh
    // (email, vé, EMS...). Nhờ đó xuất dữ liệu và khôi phục không phải gọi lại API.
    await this.students.storeSourceSnapshots(campaignId, selected);

    // Tải ảnh ngay bây giờ, dùng photoUrl vừa lấy tươi ở trên — đây là lúc
    // link còn chắc chắn sống. Sinh viên đã có ảnh (từ lần nhập trước, hoặc do
    // vận hành tự tải tay) được bỏ qua, nên gọi lại importExternal nhiều lần
    // là an toàn và chỉ tải bù phần còn thiếu.
    const photoByCode = new Map(
      selected.map((student) => [student.studentCode, student.photoUrl]),
    );
    const photos = await this.photoImporter.importMissingPhotos(
      campaignId,
      imported.items
        .filter((student) => photoByCode.get(student.studentCode)?.trim())
        .map((student) => ({
          id: student.id,
          studentCode: student.studentCode,
          photoUrl: photoByCode.get(student.studentCode)!,
        })),
      "system",
    );

    await this.audit.write(
      "system",
      "students.import_external",
      "campaign",
      campaignId,
      {
        imported: selected.length,
        eligible: eligible.length,
        // Ghi lại rõ đã bỏ qua bao nhiêu và vì sao: không ai bị loại mà không
        // có dấu vết. skippedByMajor = do khác ngành; skippedByLimit = do đã đủ
        // số N lần này, còn lại chờ lần nhập sau.
        skippedByMajor: 0,
        skippedByLimit,
        limit: dto.limit ?? null,
        majors: dto.majors ?? "tất cả",
        periodId: dto.periodId ?? "tất cả",
        photosDownloaded: photos.downloaded,
        photosFailed: photos.failed,
      },
    );
    return {
      count: selected.length,
      items: await this.students.findByCodes(
        campaignId,
        preparable.map((student) => student.studentCode),
      ),
      summary,
      periods,
      majors: groupMajors(all),
      selectedEligible: aiSelected.length,
      aiStudentIds: (await this.students.findByCodes(
        campaignId,
        aiSelected.map((student) => student.studentCode),
      )).map((student) => student.id),
      skippedByMajor: 0,
      skippedByLimit,
      photos,
    };
  }

  /** Bỏ trống danh sách ngành nghĩa là nhập tất cả; đây là hành vi cũ. */
  private filterByMajor(
    students: ExternalStudentRecord[],
    majors?: string[],
  ) {
    if (!majors?.length) return students;
    const wanted = new Set(majors.map((major) => majorKey(major)));
    return students.filter((student) => wanted.has(majorKey(student.major)));
  }

  async listExternal(campaignId: string, query: ListExternalStudentsDto) {
    await this.ensureCampaign(campaignId);
    const { all, summary, periods } = await this.getExternalCandidates({
      periodId: query.periodId,
    });
    const majors = query.majors
      ?.split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    const inScope = this.filterByMajor(all, majors);
    const candidates =
      query.eligibleOnly === "true"
        ? inScope.filter(canGenerateBanner)
        : inScope;
    const search = query.search?.trim().toLocaleLowerCase("vi-VN") ?? "";
    const matching = search
      ? candidates.filter((student) =>
          [
            student.studentCode,
            student.fullName,
            student.email,
            student.phone,
            student.className,
            student.major,
            student.ticketNumber,
          ]
            .join(" ")
            .toLocaleLowerCase("vi-VN")
            .includes(search),
        )
      : candidates;
    const page = Math.max(1, query.page);
    const pageSize = Math.min(100, Math.max(1, query.pageSize));
    return {
      summary,
      periods,
      // Trả kèm danh sách ngành với trang đầu để UI chỉ cần một lần gọi API
      // khi người vận hành bắt đầu xem dữ liệu nguồn.
      majors: groupMajors(all),
      total: matching.length,
      page,
      pageSize,
      items: matching
        .slice((page - 1) * pageSize, page * pageSize)
        .map((student) => this.externalView(student)),
    };
  }

  /** Đóng gói ảnh nguồn còn hiệu lực cùng manifest CSV cho đúng ngành đã chọn. */
  async createExternalSourcePackage(
    campaignId: string,
    majors: string[],
    periodId?: string,
  ) {
    return this.createSourcePackage(campaignId, majors, false, periodId);
  }

  /** Xuất đối soát đầy đủ: CSV luôn có mọi hồ sơ, ảnh chỉ có khi API cung cấp. */
  async createFullExternalSourcePackage(
    campaignId: string,
    periodId?: string,
  ) {
    return this.createSourcePackage(campaignId, [], true, periodId);
  }

  private async createSourcePackage(
    campaignId: string,
    majors: string[],
    includeAllRecords: boolean,
    periodId?: string,
  ) {
    await this.ensureCampaign(campaignId);
    // Lấy mới các URL ký số, tránh đóng gói thất bại vì cache của màn hình xem
    // trước đã hết hạn sau vài phút.
    const { all } = await this.getExternalCandidates({
      bypassCache: true,
      periodId,
    });
    const selected = (includeAllRecords
      ? this.filterByMajor(all, majors)
      : this.filterByMajor(all, majors).filter(canGenerateBanner))
      .sort((left, right) =>
        left.className.localeCompare(right.className, "vi") ||
        left.studentCode.localeCompare(right.studentCode, "vi"),
      );
    if (!selected.length)
      throw new BadRequestException(
        "Không có sinh viên đủ điều kiện trong các ngành đã chọn.",
      );

    const relativePath = `${campaignId}/source-packages/${includeAllRecords ? "anh-nguon-toan-bo" : "anh-nguon-da-loc"}-${Date.now()}.zip`;
    const archive = new ZipArchive({ zlib: { level: 1 } });
    const saved = this.storage.saveStream(relativePath, archive);
    const manifest = [
      "student_code,full_name,class_name,major,cohort_year,email,phone,ticket_number,photo_edit_consent,file_name,photo_source_url,download_status",
    ];
    let files = 0;
    // Tải sáu ảnh song song: đủ nhanh mà không dồn quá nhiều URL ký số cùng lúc.
    for (let offset = 0; offset < selected.length; offset += 6) {
      const group = selected.slice(offset, offset + 6);
      const downloads = await Promise.all(
        group.map(async (student) => ({
          student,
          image: student.photoUrl.trim()
            ? await this.externalApi.downloadPhoto(student.photoUrl)
            : null,
        })),
      );
      for (const { student, image } of downloads) {
        const extension = this.imageExtension(image?.mimeType, student.photoUrl);
        const archivePath = `${this.safeName(student.className || "Chua-xep-lop")}/${this.safeName(student.studentCode)}.${extension}`;
        const status = image
          ? "downloaded"
          : student.photoUrl.trim()
            ? "failed"
            : "no_photo";
        if (image) {
          const entry = once(archive, "entry");
          archive.append(image.buffer, { name: archivePath });
          await entry;
          files += 1;
        }
        manifest.push(
          [
            student.studentCode,
            student.fullName,
            student.className,
            student.major,
            student.cohortYear === null ? "" : String(student.cohortYear),
            student.email,
            student.phone,
            student.ticketNumber,
            student.photoEditPreference === "allow_edit" ? "Có" : "Không",
            image ? archivePath : "",
            student.photoUrl,
            status,
          ]
            .map((value) => this.csv(value))
            .join(","),
        );
      }
    }
    archive.append(`\uFEFF${manifest.join("\n")}`, { name: "danh-sach-sinh-vien.csv" });
    await archive.finalize();
    const stored = await saved;
    await this.audit.write("operator", includeAllRecords ? "students.full_source_package" : "students.source_package", "campaign", campaignId, {
      majors,
      records: selected.length,
      files,
      path: relativePath,
    });
    return {
      fileName: relativePath.split("/").pop(),
      eligible: selected.length,
      files,
      skipped: selected.length - files,
      size: stored.size,
      url: await this.storage.downloadUrl(relativePath),
    };
  }

  /**
   * Xuất snapshot sau khi dữ liệu đã map vào schema nội bộ. Không gọi API nguồn,
   * nên vẫn lấy được dữ liệu và tiến độ nếu API bên ngoài đang gián đoạn.
   */
  async createStandardizedExport(campaignId: string) {
    await this.ensureCampaign(campaignId);
    const students = await this.students.listForStandardizedExport(campaignId);
    if (!students.length)
      throw new BadRequestException(
        "Chưa có dữ liệu đã chuẩn hóa để xuất. Hãy hoàn tất bước nhập sinh viên trước.",
      );
    const rows = students.map((student, index) => {
      const banner = student.jobs[0];
      return [
        index + 1,
        student.studentCode,
        student.fullName,
        student.className ?? "",
        student.faculty ?? "",
        student.major ?? "",
        student.cohortYear ?? "",
        student.ceremonyYear ?? "",
        this.yesNo(student.attending),
        student.registrationStatus ?? "",
        student.externalRecordId ?? "",
        student.photoUrl ?? "",
        student.photoEditPreference ?? "",
        student.recordSource ?? "",
        student.consentConfirmedAt?.toISOString() ?? "",
        student.consentSource ?? "",
        student.assets.map((asset) => asset.path).join("\n"),
        banner?.status ?? "CHƯA TẠO",
        banner?.attempt ?? "",
        banner?.mediaId ?? "",
        banner?.error ?? "",
        student.sourceData ? JSON.stringify(student.sourceData) : "",
      ];
    });
    const relativePath = `${campaignId}/exports/du-lieu-da-chuan-hoa-${Date.now()}.xlsx`;
    const stored = await this.storage.save(
      relativePath,
      await createStandardizedStudentWorkbook(campaignId, rows),
    );
    await this.audit.write(
      "operator",
      "students.standardized_export",
      "campaign",
      campaignId,
      { students: students.length, size: stored.size, path: relativePath },
    );
    return {
      students: students.length,
      size: stored.size,
      fileName: relativePath.split("/").pop(),
      url: await this.storage.downloadUrl(relativePath),
    };
  }

  list(campaignId: string, query: ListStudentsDto) {
    const page = Math.max(1, Number(query.page));
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize)));
    return this.students.list(campaignId, page, pageSize);
  }

  private async ensureCampaign(campaignId: string) {
    if (!(await this.students.campaignExists(campaignId))) {
      throw new NotFoundException("Không tìm thấy đợt tốt nghiệp.");
    }
  }

  private async getExternalCandidates(options?: {
    bypassCache?: boolean;
    periodId?: string;
  }): Promise<{
    all: ExternalStudentRecord[];
    eligible: ExternalStudentRecord[];
    summary: ExternalStudentSummary;
    periods: RegistrationPeriod[];
  }> {
    const { items: all, periods } = await this.externalApi.list(options);
    const eligible = all.filter(canGenerateBanner);
    const years = [...new Set(all.map((student) => student.ceremonyYear))].filter(
      (year): year is number => year !== null,
    );
    return {
      all,
      eligible,
      periods,
      summary: {
        total: all.length,
        attending: all.filter((student) => student.attending).length,
        canPreparePhoto: all.filter(canPreparePhoto).length,
        canEditPhoto: all.filter(
          (student) => student.photoEditPreference === "allow_edit",
        ).length,
        eligible: eligible.length,
        skipped: all.length - eligible.length,
        ceremonyYear: years.length === 1 ? years[0] : null,
      },
    };
  }

  private externalView(student: ExternalStudentRecord) {
    return {
      externalRecordId: student.externalRecordId,
      ticketNumber: student.ticketNumber,
      studentCode: student.studentCode,
      fullName: student.fullName,
      email: student.email,
      personalEmail: student.personalEmail,
      emailVerified: student.emailVerified,
      joinAlumni: student.joinAlumni,
      phone: student.phone,
      cohortYear: student.cohortYear,
      className: student.className,
      major: student.major,
      ceremonyYear: student.ceremonyYear,
      attending: student.attending,
      registrationStatus: student.registrationStatus,
      note: student.note,
      photoUrl: student.photoUrl,
      photoCrop: student.photoCrop,
      photoEditPreference: student.photoEditPreference,
      recordSource: student.recordSource,
      language: student.language,
      createdAt: student.createdAt,
      updatedAt: student.updatedAt,
      emsStatusCode: student.emsStatusCode,
      emsStatusLabel: student.emsStatusLabel,
      emsDecisionNumber: student.emsDecisionNumber,
      emsStatusUpdatedAt: student.emsStatusUpdatedAt,
    };
  }

  private safeName(value: string) {
    return value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9._-]/g, "-");
  }

  private imageExtension(mimeType: string | undefined, sourceUrl: string) {
    if (mimeType === "image/png") return "png";
    if (mimeType === "image/webp") return "webp";
    if (mimeType === "image/gif") return "gif";
    const suffix = sourceUrl.split("?")[0].split(".").pop()?.toLowerCase();
    return suffix && /^[a-z0-9]{2,5}$/.test(suffix) ? suffix : "jpg";
  }

  private yesNo(value: boolean | null) {
    return value === null ? "" : value ? "Có" : "Không";
  }

  private csv(value: string) {
    return `"${String(value).replaceAll('"', '""')}"`;
  }
}
