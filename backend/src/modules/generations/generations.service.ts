import {
  AssetOrigin,
  AssetRole,
  GenerationStatus,
  JobSlot,
  OutputKind,
} from "@prisma/client";
import { InjectQueue } from "@nestjs/bullmq";
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { Queue } from "bullmq";
import sharp from "sharp";
import { PrismaService } from "../../common/prisma.service";
import { StorageService } from "../../common/storage/storage.service";
import { CutoutOptions, CutoutService } from "../cutout/cutout.service";
import { QwenCutoutEvaluatorService } from "../cutout/qwen-cutout-evaluator.service";

@Injectable()
export class GenerationsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CutoutService) private readonly cutout: CutoutService,
    @Inject(QwenCutoutEvaluatorService)
    private readonly qwenEvaluator: QwenCutoutEvaluatorService,
    @Inject(StorageService) private readonly storage: StorageService,
    @InjectQueue("cutout") private readonly cutoutQueue: Queue,
    @InjectQueue("image-generation") private readonly imageGenQueue: Queue,
  ) {}

  async findOne(id: string) {
    const generation = await this.prisma.generationJob.findUnique({
      where: { id },
      include: {
        student: true,
        outputs: { orderBy: { createdAt: "desc" } },
        reviews: { orderBy: { createdAt: "desc" } },
      },
    });
    if (!generation)
      throw new NotFoundException("Không tìm thấy tác vụ tạo ảnh.");
    return generation;
  }

  async retryCutout(id: string, options?: CutoutOptions) {
    const generation = await this.prisma.generationJob.findUnique({
      where: { id },
      include: {
        student: true,
        outputs: {
          where: { kind: OutputKind.GENERATED },
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
    });
    if (!generation) throw new NotFoundException("Không tìm thấy job.");
    if (generation.slot === JobSlot.BANNER)
      throw new BadRequestException("Banner không hỗ trợ tách nền.");
    if (!generation.outputs[0])
      throw new BadRequestException("Chưa có ảnh AI để tách nền.");
    if (!this.cutout.enabled())
      throw new BadRequestException("Tách nền đang tắt trên server.");

    await this.prisma.generationJob.update({
      where: { id },
      data: { status: GenerationStatus.CUTOUT_PROCESSING, error: null },
    });

    const jobId = `cutout-${generation.id}`;
    const existing = await this.cutoutQueue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (state === "failed" || state === "completed") await existing.remove();
      else if (["active", "waiting", "delayed", "prioritized"].includes(state))
        return { queued: true, status: GenerationStatus.CUTOUT_PROCESSING };
    }

    await this.cutoutQueue.add(
      "cutout",
      { generationId: generation.id, batchId: generation.batchId, options },
      {
        jobId,
        attempts: 2,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: 100,
        removeOnFail: 200,
      },
    );
    return { queued: true, status: GenerationStatus.CUTOUT_PROCESSING };
  }

  async evaluateCutout(id: string) {
    const generation = await this.prisma.generationJob.findUnique({
      where: { id },
      include: {
        outputs: {
          orderBy: { createdAt: "desc" },
        },
      },
    });
    if (!generation) throw new NotFoundException("Không tìm thấy tác vụ.");
    const generated = generation.outputs.find((o) => o.kind === OutputKind.GENERATED);
    const cutout = generation.outputs.find((o) => o.kind === OutputKind.CUTOUT);
    if (!generated || !cutout) {
      throw new BadRequestException("Cần có cả ảnh trước cắt và ảnh PNG tách nền để đánh giá.");
    }
    const [origBuffer, cutBuffer] = await Promise.all([
      this.storage.read(generated.path),
      this.storage.read(cutout.path),
    ]);
    return this.qwenEvaluator.evaluate(origBuffer, generated.mimeType, cutBuffer);
  }

  async evaluateSourceCutout(assetId: string) {
    const asset = await this.prisma.asset.findUnique({
      where: { id: assetId },
      include: {
        derivedAssets: { where: { origin: "SYNTHESIZED" }, take: 1 },
      },
    });
    if (!asset) throw new NotFoundException("Không tìm thấy ảnh nguồn.");
    const cutout = asset.derivedAssets[0];
    if (!cutout) {
      throw new BadRequestException("Chưa có ảnh PNG tách nền của ảnh nguồn này.");
    }
    const [origBuffer, cutBuffer] = await Promise.all([
      this.storage.read(asset.path),
      this.storage.read(cutout.path),
    ]);
    return this.qwenEvaluator.evaluate(origBuffer, asset.mimeType, cutBuffer);
  }

  async retrySourceCutout(assetId: string, options?: CutoutOptions) {
    const asset = await this.prisma.asset.findUnique({
      where: { id: assetId },
    });
    if (!asset) throw new NotFoundException("Không tìm thấy ảnh nguồn.");
    const jobId = `source-cutout-${asset.id}`;
    const existing = await this.cutoutQueue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (state === "failed" || state === "completed") await existing.remove();
    }
    await this.cutoutQueue.add(
      "source-cutout",
      { assetId: asset.id, options },
      {
        jobId,
        attempts: 2,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: 1000,
        removeOnFail: 1000,
      },
    );
    return { queued: true };
  }

  async saveCutoutDirectly(id: string, imageBase64: string) {
    const generation = await this.prisma.generationJob.findUnique({
      where: { id },
      include: {
        student: true,
      },
    });
    if (!generation) throw new NotFoundException("Không tìm thấy job.");
    const cleanBase64 = imageBase64.replace(/^data:image\/\w+;base64,/, "");
    const buffer = Buffer.from(cleanBase64, "base64");
    const meta = await sharp(buffer).metadata();
    const stored = await this.storage.save(
      `${generation.campaignId}/cutouts/${generation.student.studentCode}-${generation.id}.png`,
      buffer,
    );

    await this.prisma.$transaction([
      this.prisma.generationOutput.deleteMany({
        where: { jobId: generation.id, kind: OutputKind.CUTOUT },
      }),
      this.prisma.generationOutput.create({
        data: {
          jobId: generation.id,
          kind: OutputKind.CUTOUT,
          mimeType: "image/png",
          width: meta.width ?? 0,
          height: meta.height ?? 0,
          ...stored,
        },
      }),
      this.prisma.generationJob.update({
        where: { id: generation.id },
        data: {
          status: GenerationStatus.APPROVED,
          error: null,
        },
      }),
    ]);

    const cutoutUrl = await this.storage.downloadUrl(stored.path);
    return { success: true, cutoutUrl };
  }

  async saveSourceCutoutDirectly(assetId: string, imageBase64: string) {
    const asset = await this.prisma.asset.findUnique({
      where: { id: assetId },
      include: {
        student: { select: { studentCode: true } },
      },
    });
    if (!asset) throw new NotFoundException("Không tìm thấy ảnh nguồn.");
    const cleanBase64 = imageBase64.replace(/^data:image\/\w+;base64,/, "");
    const buffer = Buffer.from(cleanBase64, "base64");
    const meta = await sharp(buffer).metadata();
    const studentCode = asset.student?.studentCode || asset.id;
    const stored = await this.storage.save(
      `${asset.campaignId}/source-cutouts/${studentCode}-${asset.id}.png`,
      buffer,
    );

    await this.prisma.$transaction([
      this.prisma.asset.deleteMany({
        where: { sourceAssetId: asset.id, origin: AssetOrigin.SYNTHESIZED },
      }),
      this.prisma.asset.create({
        data: {
          fileName: `${studentCode}-${asset.id}.png`,
          campaignId: asset.campaignId,
          studentId: asset.studentId,
          sourceAssetId: asset.id,
          origin: AssetOrigin.SYNTHESIZED,
          role: AssetRole.GRADUATION,
          mimeType: "image/png",
          classifiedBy: "manual-refine",
          ...stored,
        },
      }),
    ]);

    const cutoutUrl = await this.storage.downloadUrl(stored.path);
    return { success: true, cutoutUrl };
  }

  async prepareCampaignCutouts(campaignId: string) {
    if (!this.cutout.enabled())
      throw new BadRequestException("Tách nền đang tắt trên server.");
    const jobs = await this.prisma.generationJob.findMany({
      where: {
        campaignId,
        slot: JobSlot.OUTFIT_GRADUATION,
        outputs: { some: { kind: OutputKind.GENERATED } },
        NOT: { outputs: { some: { kind: OutputKind.CUTOUT } } },
      },
      select: { id: true },
      orderBy: { updatedAt: "asc" },
    });
    for (const job of jobs) await this.retryCutout(job.id);
    const sources = await this.prisma.asset.findMany({
      where: {
        campaignId,
        studentId: { not: null },
        origin: "UPLOADED",
        NOT: { derivedAssets: { some: { origin: "SYNTHESIZED" } } },
      },
      select: { id: true },
    });
    for (const source of sources) {
      const jobId = `source-cutout-${source.id}`;
      const existing = await this.cutoutQueue.getJob(jobId);
      const state = existing ? await existing.getState() : null;
      if (state && ["active", "waiting", "delayed", "prioritized"].includes(state)) continue;
      if (existing && ["failed", "completed"].includes(state ?? "")) await existing.remove();
      await this.cutoutQueue.add("source-cutout", { assetId: source.id }, {
        jobId,
        attempts: 2,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: 1000,
        removeOnFail: 1000,
      });
    }
    const queued = jobs.length + sources.length;
    return { queued, ready: queued === 0, generationQueued: jobs.length, sourceQueued: sources.length };
  }

  async cutoutStatus(campaignId: string) {
    const where = { campaignId, studentId: { not: null }, origin: "UPLOADED" as const };
    const [total, completed, failed] = await Promise.all([
      this.prisma.asset.count({ where }),
      this.prisma.asset.count({
        where: { ...where, derivedAssets: { some: { origin: "SYNTHESIZED" } } },
      }),
      this.cutoutQueue.getFailedCount(),
    ]);
    return {
      total,
      completed,
      pending: Math.max(0, total - completed),
      // Queue failures are global; used as a warning only, never as campaign completion.
      queueFailed: failed,
    };
  }

  async listSourceCutouts(campaignId: string, page = 1, pageSize = 24) {
    const where = { campaignId, studentId: { not: null }, origin: "UPLOADED" as const };
    const [total, sources] = await this.prisma.$transaction([
      this.prisma.asset.count({ where }),
      this.prisma.asset.findMany({
        where,
        orderBy: { createdAt: "asc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          student: {
            select: {
              id: true,
              studentCode: true,
              fullName: true,
              photoEditPreference: true,
              assets: true,
              jobs: {
                where: { status: "APPROVED" },
                orderBy: { updatedAt: "desc" },
                take: 1,
                include: { outputs: true },
              },
            },
          },
          derivedAssets: {
            where: { origin: "SYNTHESIZED" },
            orderBy: { createdAt: "desc" },
          },
        },
      }),
    ]);

    const items = await Promise.all(
      sources.map(async (asset) => {
        const student = asset.student;
        const approvedJob = student?.jobs?.[0];
        const uploadedAsset = student?.assets.find((a) => a.origin === "UPLOADED") || asset;
        const sourceCutoutAsset =
          student?.assets.find((a) => a.origin === "SYNTHESIZED" && a.sourceAssetId) ||
          asset.derivedAssets[0];

        const isOriginalChoice =
          !approvedJob ||
          approvedJob.outputPath === uploadedAsset.path ||
          student?.assets.some((a) => a.origin === "SYNTHESIZED" && a.classifiedBy === "reviewer:original");

        let originalPath = uploadedAsset.path;
        let cutoutPath = sourceCutoutAsset?.path || null;
        let generationId: string | null = null;
        let isGenerationJob = false;

        if (approvedJob && !isOriginalChoice) {
          const genOutput = approvedJob.outputs.find((o) => o.kind === "GENERATED") || approvedJob.outputs[0];
          const cutoutOutput = approvedJob.outputs.find((o) => o.kind === "CUTOUT");
          if (genOutput || approvedJob.outputPath) {
            originalPath = approvedJob.outputPath || genOutput?.path || uploadedAsset.path;
            isGenerationJob = true;
            generationId = approvedJob.id;
          }
          if (cutoutOutput) {
            cutoutPath = cutoutOutput.path;
          }
        }

        return {
          id: asset.id,
          studentCode: student?.studentCode || "",
          fullName: student?.fullName || "",
          photoEditPreference: student?.photoEditPreference || "keep_original",
          originalUrl: await this.storage.downloadUrl(originalPath),
          cutoutUrl: cutoutPath ? await this.storage.downloadUrl(cutoutPath) : null,
          sourceUrl: await this.storage.downloadUrl(uploadedAsset.path),
          isGenerationJob,
          generationId,
          assetId: uploadedAsset.id,
          isOriginalChoice,
        };
      }),
    );

    return { total, page, pageSize, items };
  }

  async queueStudentForOutfit(campaignId: string, studentCode: string) {
    const student = await this.prisma.student.findFirst({
      where: { campaignId, studentCode },
      include: {
        assets: { where: { origin: "UPLOADED" } },
        campaign: { include: { assets: true } },
      },
    });
    if (!student) {
      throw new NotFoundException(`Không tìm thấy sinh viên ${studentCode}`);
    }
    const sourceAsset = student.assets[0];
    if (!sourceAsset) {
      throw new BadRequestException(`Sinh viên ${studentCode} chưa có ảnh nguồn.`);
    }

    const prompt =
      student.campaign.graduationPrompt ||
      "Chân dung tốt nghiệp đại học trang trọng, mặc áo cử nhân chỉnh tề, sắc nét.";

    let batch = await this.prisma.generationBatch.findFirst({
      where: {
        campaignId,
        kind: "OUTFIT" as any,
        status: { in: ["READY", "QUEUED", "PROCESSING"] as any },
      },
      orderBy: { createdAt: "desc" },
    });
    if (!batch) {
      batch = await this.prisma.generationBatch.create({
        data: {
          campaignId,
          name: "Lô ghép lễ phục bổ sung",
          kind: "OUTFIT" as any,
          status: "PROCESSING" as any,
        },
      });
    }

    const existingJob = await this.prisma.generationJob.findFirst({
      where: {
        studentId: student.id,
        campaignId,
        slot: JobSlot.OUTFIT_GRADUATION,
      },
      orderBy: { createdAt: "desc" },
    });

    let jobId = existingJob?.id;
    if (existingJob) {
      await this.prisma.generationJob.update({
        where: { id: existingJob.id },
        data: {
          status: GenerationStatus.QUEUED,
          batchId: batch.id,
          prompt,
          sourceAssetId: sourceAsset.id,
        },
      });
    } else {
      const job = await this.prisma.generationJob.create({
        data: {
          campaignId,
          batchId: batch.id,
          studentId: student.id,
          sourceAssetId: sourceAsset.id,
          prompt,
          slot: JobSlot.OUTFIT_GRADUATION,
          status: GenerationStatus.QUEUED,
        },
      });
      jobId = job.id;
    }

    await this.imageGenQueue.add(
      "generate-outfit",
      { generationId: jobId, batchId: batch.id },
      {
        jobId: `generation-${jobId}-${Date.now()}`,
        attempts: 3,
        backoff: { type: "exponential", delay: 5000 },
        priority: 1,
        removeOnComplete: 1000,
        removeOnFail: 2000,
      },
    );

    return {
      ok: true,
      studentCode,
      message: `Đã đưa sinh viên ${student.fullName} (${studentCode}) vào hàng đợi tạo ảnh AI.`,
    };
  }
}
