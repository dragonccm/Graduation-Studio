import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { CampaignsRepository } from "./campaigns.repository";
import { CreateCampaignDto } from "./dto/create-campaign.dto";
import { StorageService } from "../../common/storage/storage.service";
import {
  DEFAULT_BANNER_PROMPT,
  DEFAULT_OUTFIT_PROMPTS,
} from "../outfits/outfit.types";

@Injectable()
export class CampaignsService {
  constructor(
    @Inject(CampaignsRepository)
    private readonly campaigns: CampaignsRepository,
    @Inject(StorageService)
    private readonly storage: StorageService,
  ) {}

  create(dto: CreateCampaignDto) {
    return this.campaigns.create(dto);
  }

  defaultPrompts() {
    return {
      banner: DEFAULT_BANNER_PROMPT,
      blouse: DEFAULT_OUTFIT_PROMPTS.OUTFIT_BLOUSE,
      graduation: DEFAULT_OUTFIT_PROMPTS.OUTFIT_GRADUATION,
    };
  }

  async update(id: string, dto: CreateCampaignDto) {
    await this.get(id);
    return this.campaigns.update(id, dto);
  }

  async list() {
    const [campaigns, groupedJobs] = await Promise.all([
      this.campaigns.findMany(),
      this.campaigns.countJobsByCampaignAndStatus(),
    ]);
    const counts = new Map<string, Map<string, number>>();
    groupedJobs.forEach((group) => {
      const campaign = counts.get(group.campaignId) ?? new Map<string, number>();
      campaign.set(group.status, group._count._all);
      counts.set(group.campaignId, campaign);
    });
    const count = (campaignId: string, statuses: string[]) => {
      const campaign = counts.get(campaignId);
      return statuses.reduce((sum, status) => sum + (campaign?.get(status) ?? 0), 0);
    };
    return campaigns.map((campaign) => ({
      ...campaign,
      stats: {
        students: campaign._count.students,
        batches: campaign._count.batches,
        jobs: campaign._count.jobs,
        processing: count(campaign.id, [
          "QUEUED",
          "CREATING",
          "PENDING",
          "DOWNLOADING",
          "AUTO_CHECK",
        ]),
        reviewReady: count(campaign.id, ["REVIEW_REQUIRED", "SUSPICIOUS"]),
        approved: count(campaign.id, ["APPROVED"]),
        rejected: count(campaign.id, ["REJECTED"]),
        failed: count(campaign.id, ["FAILED"]),
      },
    }));
  }

  async get(id: string) {
    const campaign = await this.campaigns.findById(id);
    if (!campaign)
      throw new NotFoundException("Không tìm thấy đợt tốt nghiệp.");
    return campaign;
  }

  async delete(id: string) {
    await this.get(id);
    await this.campaigns.delete(id);
    await this.storage.removeDirectory(id);
    return { id, deleted: true };
  }
}
