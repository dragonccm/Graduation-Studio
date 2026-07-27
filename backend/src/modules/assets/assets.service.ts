import type { MultipartFile } from "@fastify/multipart";
import { AssetRole } from "@prisma/client";
import { basename, extname } from "node:path";
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { StorageService } from "../../common/storage/storage.service";
import { AuditService } from "../audit/audit.service";
import { CAMPAIGN_TEMPLATE_ROLES } from "../outfits/outfit.types";
import { AssetsRepository } from "./assets.repository";

@Injectable()
export class AssetsService {
  constructor(
    @Inject(AssetsRepository) private readonly assets: AssetsRepository,
    @Inject(StorageService) private readonly storage: StorageService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /**
   * Ba ảnh mẫu cấp đợt: mẫu thành phẩm (bố cục banner), mẫu áo blouse và mẫu lễ
   * phục. Hai mẫu áo là tham chiếu bắt buộc cho bước Ghép áo.
   */
  async uploadTemplate(
    campaignId: string,
    rawRole: string,
    file?: MultipartFile,
  ) {
    await this.ensureCampaign(campaignId);
    const role = this.parseTemplateRole(rawRole);
    if (!file) throw new BadRequestException("Chưa chọn ảnh mẫu.");
    this.ensureImage(file);
    const buffer = await file.toBuffer();
    const stored = await this.storage.save(
      `${campaignId}/template/${role.toLowerCase()}/${Date.now()}-${file.filename}`,
      buffer,
    );
    const asset = await this.assets.replaceTemplate(
      campaignId,
      role,
      file.filename,
      file.mimetype,
      stored,
    );
    await this.audit.write(
      "system",
      "template.upload",
      "campaign",
      campaignId,
      { assetId: asset.id, fileName: file.filename, role },
    );
    return { ...asset, url: await this.storage.downloadUrl(asset.path) };
  }

  async listTemplates(campaignId: string) {
    await this.ensureCampaign(campaignId);
    const assets = await this.assets.findCampaignTemplates(
      campaignId,
      CAMPAIGN_TEMPLATE_ROLES,
    );
    return Promise.all(
      assets.map(async (asset) => ({
        ...asset,
        url: await this.storage.downloadUrl(asset.path),
      })),
    );
  }

  async uploadStudentFiles(
    campaignId: string,
    rawRole: string,
    files: AsyncIterableIterator<MultipartFile>,
  ) {
    await this.ensureCampaign(campaignId);
    const role = this.parseStudentRole(rawRole);
    const students = await this.assets.findStudents(campaignId);
    const expected = new Map<string, (typeof students)[number] | null>();
    const registerName = (
      name: string,
      student: (typeof students)[number],
    ) => {
      const key = name.trim().toLowerCase();
      if (key) expected.set(key, expected.has(key) ? null : student);
    };
    for (const student of students) {
      // Ảnh chưa phân loại chưa biết thuộc vai nào nên khớp theo cả hai tên file.
      const names =
        role === AssetRole.BLOUSE
          ? [student.blouseFileName]
          : role === AssetRole.GRADUATION
            ? [student.graduationFileName]
            : [student.blouseFileName, student.graduationFileName];
      for (const name of names) {
        if (!name?.trim()) continue;
        registerName(name, student);
        registerName(this.fileStem(name), student);
      }
      registerName(student.studentCode, student);
    }
    const matched: string[] = [];
    const unmatched: string[] = [];
    for await (const file of files) {
      this.ensureImage(file);
      const fileName = file.filename.toLowerCase();
      const student = expected.has(fileName)
        ? expected.get(fileName)
        : expected.get(this.fileStem(file.filename));
      if (!student) {
        unmatched.push(file.filename);
        file.file.resume();
        continue;
      }
      const buffer = await file.toBuffer();
      const stored = await this.storage.save(
        `${campaignId}/sources/${role.toLowerCase()}/${student.studentCode}-${file.filename}`,
        buffer,
      );
      await this.assets.upsertStudentAsset(
        campaignId,
        student.id,
        role,
        file.filename,
        file.mimetype,
        stored,
      );
      matched.push(student.studentCode);
    }
    await this.audit.write(
      "system",
      "assets.bulk_upload",
      "campaign",
      campaignId,
      { role, matched: matched.length, unmatched: unmatched.length },
    );
    return {
      role,
      matchedCount: matched.length,
      unmatchedCount: unmatched.length,
      matchedStudentCodes: matched,
      unmatchedFiles: unmatched,
    };
  }

  private async ensureCampaign(id: string) {
    if (!(await this.assets.findCampaign(id)))
      throw new NotFoundException("Không tìm thấy đợt tốt nghiệp.");
  }

  private ensureImage(file: MultipartFile) {
    if (!file.mimetype.startsWith("image/"))
      throw new BadRequestException(`File ${file.filename} không phải ảnh.`);
  }

  private parseTemplateRole(value: string) {
    // "template" giữ nguyên nghĩa cũ là ảnh mẫu thành phẩm, để đường gọi cũ
    // không gãy.
    const alias: Record<string, AssetRole> = {
      template: AssetRole.TEMPLATE,
      result: AssetRole.TEMPLATE,
      diploma: AssetRole.DIPLOMA_TEMPLATE,
      blouse: AssetRole.BLOUSE_TEMPLATE,
      graduation: AssetRole.GRADUATION_TEMPLATE,
    };
    const role = alias[value.toLowerCase()];
    if (!role)
      throw new BadRequestException(
        "Loại ảnh mẫu phải là template, blouse hoặc graduation.",
      );
    return role;
  }

  private parseStudentRole(value: string) {
    const allowed: AssetRole[] = [
      AssetRole.BLOUSE,
      AssetRole.GRADUATION,
      AssetRole.CASUAL,
      AssetRole.UNCLASSIFIED,
    ];
    const role = value.toUpperCase() as AssetRole;
    if (!allowed.includes(role))
      throw new BadRequestException(
        "Loại ảnh phải là blouse, graduation, casual hoặc unclassified.",
      );
    return role;
  }

  private fileStem(fileName: string) {
    return basename(fileName, extname(fileName)).trim().toLowerCase();
  }
}
