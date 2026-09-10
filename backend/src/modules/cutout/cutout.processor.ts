import { AssetOrigin, GenerationStatus, JobSlot, OutputKind } from "@prisma/client";
import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Inject, Injectable, Logger } from "@nestjs/common";
import type { Job } from "bullmq";
import { PrismaService } from "../../common/prisma.service";
import { StorageService } from "../../common/storage/storage.service";
import { AuditService } from "../audit/audit.service";
import { CutoutOptions, CutoutService } from "./cutout.service";

type CutoutJobData = {
  generationId?: string;
  batchId?: string;
  assetId?: string;
  options?: CutoutOptions;
};

@Injectable()
@Processor("cutout", { concurrency: 4 })
export class CutoutProcessor extends WorkerHost {
  private readonly logger = new Logger(CutoutProcessor.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(StorageService) private readonly storage: StorageService,
    @Inject(CutoutService) private readonly cutout: CutoutService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {
    super();
  }

  async process(queueJob: Job<CutoutJobData>) {
    if (queueJob.data.assetId) return this.processSourceAsset(queueJob.data.assetId, queueJob.data.options);
    if (!queueJob.data.generationId || !queueJob.data.batchId) return;
    const generation = await this.prisma.generationJob.findUnique({
      where: { id: queueJob.data.generationId },
      include: {
        student: true,
        outputs: { where: { kind: OutputKind.GENERATED }, orderBy: { createdAt: "desc" }, take: 1 },
      },
    });
    if (!generation || generation.slot === JobSlot.BANNER) return;
    if (generation.status !== GenerationStatus.CUTOUT_PROCESSING) return;

    const source = generation.outputs[0];
    if (!source) {
      await this.fail(generation.id, generation.batchId, "Không có ảnh AI để tách nền.");
      return;
    }

    try {
      const input = await this.storage.read(source.path);
      const result = await this.cutout.run(input, queueJob.data.options);
      const stored = await this.storage.save(
        `${generation.campaignId}/cutouts/${generation.student.studentCode}-${generation.id}.png`,
        result.buffer,
      );
      const priorReview = await this.prisma.review.findFirst({
        where: { jobId: generation.id },
        orderBy: { createdAt: "desc" },
        select: { decision: true },
      });
      const nextStatus =
        priorReview?.decision === "APPROVED"
          ? GenerationStatus.APPROVED
          : GenerationStatus.REVIEW_REQUIRED;
      await this.prisma.$transaction([
        this.prisma.generationOutput.create({
          data: {
            jobId: generation.id,
            kind: OutputKind.CUTOUT,
            mimeType: "image/png",
            width: result.width,
            height: result.height,
            ...stored,
          },
        }),
        this.prisma.generationJob.update({
          where: { id: generation.id },
          data: {
            status: nextStatus,
            error: null,
          },
        }),
      ]);
      await this.audit.write(
        "worker",
        "cutout.completed",
        "generation_job",
        generation.id,
        { batchId: generation.batchId },
      );
      await this.updateBatchProgress(generation.batchId);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Tách nền thất bại.";
      this.logger.warn(`Cutout job ${generation.id}: ${message}`);
      await this.fail(generation.id, generation.batchId, message);
    }
  }

  private async processSourceAsset(assetId: string, options?: CutoutOptions) {
    const asset = await this.prisma.asset.findUnique({
      where: { id: assetId },
      include: { student: { select: { studentCode: true } } },
    });
    if (!asset?.studentId || asset.origin !== AssetOrigin.UPLOADED) return;
    const existing = await this.prisma.asset.findFirst({
      where: { sourceAssetId: asset.id, origin: AssetOrigin.SYNTHESIZED },
      select: { id: true, path: true },
    });
    try {
      const result = await this.cutout.run(await this.storage.read(asset.path), options);
      const stored = await this.storage.save(
        `${asset.campaignId}/source-cutouts/${asset.student?.studentCode ?? asset.studentId}-${asset.id}.png`,
        result.buffer,
      );
      if (existing) {
        await this.prisma.asset.update({
          where: { id: existing.id },
          data: {
            mimeType: "image/png",
            ...stored,
          },
        });
      } else {
        await this.prisma.asset.create({
          data: {
            campaignId: asset.campaignId,
            studentId: asset.studentId,
            sourceAssetId: asset.id,
            role: asset.role,
            origin: AssetOrigin.SYNTHESIZED,
            fileName: `${asset.fileName.replace(/\.[^.]+$/, "")}-cutout.png`,
            mimeType: "image/png",
            ...stored,
          },
        });
      }
      await this.audit.write("worker", "cutout.source_completed", "asset", asset.id, {});
    } catch (error) {
      this.logger.warn(`Source cutout ${asset.id}: ${error instanceof Error ? error.message : "failed"}`);
      throw error;
    }
  }

  private async fail(jobId: string, batchId: string, message: string) {
    const priorReview = await this.prisma.review.findFirst({
      where: { jobId },
      orderBy: { createdAt: "desc" },
      select: { decision: true },
    });
    const nextStatus =
      priorReview?.decision === "APPROVED"
        ? GenerationStatus.APPROVED
        : GenerationStatus.REVIEW_REQUIRED;
    await this.prisma.generationJob.update({
      where: { id: jobId },
      data: {
        status: nextStatus,
        error: message,
      },
    });
    await this.updateBatchProgress(batchId);
  }

  private async updateBatchProgress(batchId: string) {
    const [total, completed, failed] = await Promise.all([
      this.prisma.generationJob.count({ where: { batchId } }),
      this.prisma.generationJob.count({
        where: {
          batchId,
          status: {
            in: [
              GenerationStatus.REVIEW_REQUIRED,
              GenerationStatus.SUSPICIOUS,
              GenerationStatus.APPROVED,
              GenerationStatus.REJECTED,
            ],
          },
        },
      }),
      this.prisma.generationJob.count({
        where: { batchId, status: GenerationStatus.FAILED },
      }),
    ]);
    await this.prisma.generationBatch.update({
      where: { id: batchId },
      data: {
        completedJobs: completed,
        failedJobs: failed,
        totalJobs: total,
        status:
          completed + failed >= total
            ? failed > 0 && completed === 0
              ? "FAILED"
              : "COMPLETED"
            : "PROCESSING",
      },
    });
  }
}
