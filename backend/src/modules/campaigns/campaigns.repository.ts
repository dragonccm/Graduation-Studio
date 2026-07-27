import { GenerationStatus } from "@prisma/client";
import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../common/prisma.service";
import { CreateCampaignDto } from "./dto/create-campaign.dto";

@Injectable()
export class CampaignsRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  create(data: CreateCampaignDto) {
    return this.prisma.campaign.create({ data });
  }

  update(id: string, data: CreateCampaignDto) {
    return this.prisma.campaign.update({ where: { id }, data });
  }

  delete(id: string) {
    return this.prisma.campaign.delete({ where: { id } });
  }

  findMany() {
    return this.prisma.campaign.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        _count: { select: { students: true, batches: true, jobs: true } },
      },
    });
  }

  countJobsByCampaignAndStatus() {
    return this.prisma.generationJob.groupBy({
      by: ["campaignId", "status"],
      _count: { _all: true },
      where: {
        status: {
          in: [
            GenerationStatus.QUEUED,
            GenerationStatus.CREATING,
            GenerationStatus.PENDING,
            GenerationStatus.DOWNLOADING,
            GenerationStatus.AUTO_CHECK,
            GenerationStatus.REVIEW_REQUIRED,
            GenerationStatus.SUSPICIOUS,
            GenerationStatus.APPROVED,
            GenerationStatus.REJECTED,
            GenerationStatus.FAILED,
          ],
        },
      },
    });
  }

  findById(id: string) {
    return this.prisma.campaign.findUnique({
      where: { id },
      include: {
        assets: { where: { role: "TEMPLATE" }, take: 1 },
        _count: { select: { students: true, batches: true, jobs: true } },
      },
    });
  }
}
