import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  AssetOrigin,
  AssetRole,
  GenerationStatus,
  JobSlot,
  PrismaClient,
} from "@prisma/client";
import { authenticate, request } from "./api-test-client";

const workspace = join(__dirname, "../..");
// Fixture riêng của bộ test: thư mục template/ là asset của trường và thay đổi
// theo thiết kế, không được để bài test phụ thuộc vào nó.
const sampleImage = join(__dirname, "fixtures", "portrait.jpg");
const prisma = new PrismaClient();

type Overview = {
  classifier: { name: string; available: boolean };
  templates: { blouse: boolean; graduation: boolean };
  total: number;
  unlabelledPhotos: number;
  plannedJobs: number;
  ready: number;
  needs_label: number;
  needs_synthesis: number;
  no_photo: number;
};

type OutfitList = {
  items: Array<{ studentCode: string; state: string; photos: Array<{ id: string }> }>;
};

function check(condition: unknown, message: string) {
  if (!condition) throw new Error(`Sai kỳ vọng: ${message}`);
}

function jsonBody(body: unknown): RequestInit {
  return { headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
}

/** Một ảnh dùng chung, đặt tên theo mã sinh viên để backend khớp theo mã. */
async function photoForm(fileNames: string[]) {
  const content = await readFile(sampleImage);
  const form = new FormData();
  for (const name of fileNames)
    form.append("files", new Blob([content], { type: "image/jpeg" }), name);
  return form;
}

async function uploadTemplate(campaignId: string, role: string) {
  const content = await readFile(sampleImage);
  const form = new FormData();
  form.append("file", new Blob([content], { type: "image/jpeg" }), "portrait.jpg");
  return request(`/campaigns/${campaignId}/assets/templates/${role}`, {
    method: "POST",
    body: form,
  });
}

async function main() {
  let campaignId = "";
  try {
    await authenticate();
    const campaign = await request<{ id: string }>("/campaigns", {
      method: "POST",
      ...jsonBody({
        name: "Kiểm thử ghép áo",
        faculty: "Khoa kiểm thử",
        prompt: "Keep the face accurate and use the reference layout.",
        aspectRatio: "3:4",
      }),
    });
    campaignId = campaign.id;

    // Không sinh viên nào khai tên file: đúng như dữ liệu nhập từ API sinh viên.
    await request(`/campaigns/${campaignId}/students/import`, {
      method: "POST",
      ...jsonBody({
        consentSource: "outfit-smoke-test",
        students: [
          { studentCode: "OUTFIT001", fullName: "Chỉ có đồ thường", className: "TEST", consentConfirmed: true },
          { studentCode: "OUTFIT002", fullName: "Chỉ có lễ phục", className: "TEST", consentConfirmed: true },
          { studentCode: "OUTFIT003", fullName: "Chưa nộp ảnh", className: "TEST", consentConfirmed: true },
        ],
      }),
    });

    const upload = await request<{ matchedCount: number }>(
      `/campaigns/${campaignId}/assets/unclassified`,
      { method: "POST", body: await photoForm(["OUTFIT001.jpg", "OUTFIT002.jpg"]) },
    );
    check(upload.matchedCount === 2, `khớp ảnh theo mã sinh viên, nhận ${upload.matchedCount}`);

    const overviewUrl = `/campaigns/${campaignId}/outfits/overview`;
    let overview = await request<Overview>(overviewUrl);
    check(overview.needs_label === 2, `2 hồ sơ chờ gán nhãn, nhận ${overview.needs_label}`);
    check(overview.no_photo === 1, `1 hồ sơ chưa có ảnh, nhận ${overview.no_photo}`);
    check(overview.plannedJobs === 0, "chưa gán nhãn thì chưa lập được kế hoạch ghép");

    const list = await request<OutfitList>(`/campaigns/${campaignId}/outfits?page=1&pageSize=50`);
    const photoOf = (code: string) =>
      list.items.find((item) => item.studentCode === code)!.photos[0].id;
    await request(`/outfits/photos/${photoOf("OUTFIT001")}/label`, {
      method: "PATCH",
      ...jsonBody({ role: AssetRole.CASUAL }),
    });
    await request(`/outfits/photos/${photoOf("OUTFIT002")}/label`, {
      method: "PATCH",
      ...jsonBody({ role: AssetRole.GRADUATION }),
    });

    overview = await request<Overview>(overviewUrl);
    check(overview.needs_label === 0, "gán nhãn xong thì không còn hồ sơ chờ nhãn");
    check(overview.needs_synthesis === 2, `2 hồ sơ cần ghép, nhận ${overview.needs_synthesis}`);
    // Đồ thường cần cả hai áo, lễ phục chỉ cần thêm blouse.
    check(overview.plannedJobs === 3, `3 ảnh cần ghép, nhận ${overview.plannedJobs}`);
    check(
      !overview.templates.blouse && !overview.templates.graduation,
      "chưa tải ảnh mẫu áo thì overview phải báo thiếu",
    );

    // Chưa có ảnh mẫu áo thì phải bị chặn ngay, không để job chết trong worker.
    const blocked = await request(`/campaigns/${campaignId}/outfits/prepare`, {
      method: "POST",
    }).then(
      () => null,
      (reason: Error) => reason.message,
    );
    check(
      blocked?.includes("ảnh mẫu"),
      `thiếu ảnh mẫu áo phải bị chặn khi chia lô, nhận: ${blocked}`,
    );

    await uploadTemplate(campaignId, "template");
    await uploadTemplate(campaignId, "blouse");
    await uploadTemplate(campaignId, "graduation");
    overview = await request<Overview>(overviewUrl);
    check(
      overview.templates.blouse && overview.templates.graduation,
      "tải xong ảnh mẫu áo thì overview phải báo đủ",
    );

    const prepared = await request<{ batches: number; jobs: number }>(
      `/campaigns/${campaignId}/outfits/prepare`,
      { method: "POST" },
    );
    check(prepared.jobs === 3 && prepared.batches === 1, `1 lô/3 job, nhận ${prepared.batches}/${prepared.jobs}`);

    const jobs = await prisma.generationJob.findMany({
      where: { campaignId },
      include: { student: { select: { studentCode: true } } },
    });
    const slotsOf = (code: string) =>
      jobs.filter((job) => job.student.studentCode === code).map((job) => job.slot).sort().join(",");
    check(
      slotsOf("OUTFIT001") === `${JobSlot.OUTFIT_BLOUSE},${JobSlot.OUTFIT_GRADUATION}`,
      `ảnh đồ thường phải sinh cả hai vai, nhận ${slotsOf("OUTFIT001")}`,
    );
    check(slotsOf("OUTFIT002") === JobSlot.OUTFIT_BLOUSE, `chỉ thiếu blouse, nhận ${slotsOf("OUTFIT002")}`);
    check(jobs.every((job) => job.sourceAssetId), "mọi job ghép phải trỏ về ảnh nguồn");
    check(jobs.every((job) => job.prompt.trim().length > 0), "mọi job ghép phải có prompt");

    // Chạy lại prepare không được tạo trùng job.
    await request(`/campaigns/${campaignId}/outfits/prepare`, { method: "POST" }).catch(() => undefined);
    check(
      (await prisma.generationJob.count({ where: { campaignId } })) === 3,
      "chạy lại chia lô không được tạo job trùng",
    );

    // Giả lập một ảnh ghép đã tạo xong và vào hàng duyệt.
    const blouseJob = jobs.find(
      (job) => job.student.studentCode === "OUTFIT002" && job.slot === JobSlot.OUTFIT_BLOUSE,
    )!;
    const source = await prisma.asset.findUniqueOrThrow({ where: { id: blouseJob.sourceAssetId! } });
    await prisma.generationOutput.create({
      data: {
        jobId: blouseJob.id,
        path: source.path,
        mimeType: "image/jpeg",
        size: source.size,
        checksum: "outfit-smoke-checksum",
        width: 900,
        height: 1200,
      },
    });
    await prisma.generationJob.update({
      where: { id: blouseJob.id },
      data: { status: GenerationStatus.REVIEW_REQUIRED, outputPath: source.path },
    });

    const queue = (kind: string) =>
      request<{ total: number; items: Array<{ slot: string; sourcePhoto: { url: string } | null }> }>(
        `/campaigns/${campaignId}/reviews?reviewer=smoke&tier=quick&kind=${kind}&page=1&pageSize=50`,
      );
    const outfitQueue = await queue("outfit");
    const bannerQueue = await queue("banner");
    check(outfitQueue.total === 1, `hàng duyệt ảnh ghép có 1 ảnh, nhận ${outfitQueue.total}`);
    check(bannerQueue.total === 0, `ảnh ghép không được lọt vào hàng duyệt banner, nhận ${bannerQueue.total}`);
    check(outfitQueue.items[0].sourcePhoto !== null, "người duyệt phải thấy ảnh nguồn để đối chiếu mặt");

    // Chốt chặn quan trọng nhất: ảnh ghép chưa duyệt không được là ảnh nguồn.
    check(
      !(await prisma.asset.findFirst({
        where: { studentId: blouseJob.studentId, role: AssetRole.BLOUSE },
      })),
      "ảnh ghép chưa duyệt không được trở thành ảnh nguồn",
    );

    const decision = await request<{ bannerQueued: boolean }>(
      `/reviews/${blouseJob.id}/decision`,
      {
        method: "POST",
        ...jsonBody({ reviewer: "smoke", decision: "APPROVED" }),
      },
    );

    const promoted = await prisma.asset.findFirst({
      where: { studentId: blouseJob.studentId, role: AssetRole.BLOUSE },
    });
    check(promoted !== null, "duyệt đạt phải biến ảnh ghép thành ảnh nguồn");
    check(promoted!.origin === AssetOrigin.SYNTHESIZED, "ảnh nguồn mới phải được đánh dấu là ảnh ghép");
    check(promoted!.sourceAssetId === source.id, "ảnh ghép phải truy vết được về ảnh gốc");

    overview = await request<Overview>(overviewUrl);
    check(overview.ready === 1, `OUTFIT002 phải đủ hai ảnh sau khi duyệt, nhận ready=${overview.ready}`);

    const eligible = await prisma.student.count({
      where: {
        campaignId,
        consentConfirmedAt: { not: null },
        AND: [
          { assets: { some: { role: AssetRole.BLOUSE } } },
          { assets: { some: { role: AssetRole.GRADUATION } } },
        ],
      },
    });
    check(eligible === 1, `chỉ hồ sơ đủ hai ảnh mới vào được lô banner, nhận ${eligible}`);

    // "Từng người một": duyệt đạt ảnh ghép làm OUTFIT002 đủ hai ảnh, nên banner
    // của RIÊNG người đó phải được tạo ngay, không chờ cả lô ghép áo xong.
    check(decision.bannerQueued, "duyệt đạt ảnh ghép cuối phải tự tạo banner cho người đó");
    const bannerJobs = await prisma.generationJob.findMany({
      where: { campaignId, slot: JobSlot.BANNER },
      select: { studentId: true },
    });
    check(
      bannerJobs.length === 1 && bannerJobs[0].studentId === blouseJob.studentId,
      `chỉ người vừa đủ ảnh mới có job banner, nhận ${bannerJobs.length} job`,
    );

    // OUTFIT001 (chỉ có ảnh đồ thường) vẫn đang chờ ghép, chưa được tạo banner.
    const stillWaiting = await prisma.generationJob.count({
      where: { campaignId, slot: { not: JobSlot.BANNER }, status: GenerationStatus.DRAFT },
    });
    check(stillWaiting === 2, `2 job ghép áo còn lại phải chưa bị đụng tới, nhận ${stillWaiting}`);

    console.log(
      JSON.stringify({
        status: "ok",
        classifier: overview.classifier.name,
        plannedJobs: prepared.jobs,
        outfitReviewQueue: outfitQueue.total,
        promotedRole: promoted!.role,
        promotedOrigin: promoted!.origin,
        bannerEligible: eligible,
        bannerAutoQueued: decision.bannerQueued,
      }),
    );
  } finally {
    if (campaignId) {
      await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
      await rm(join(workspace, "uploads", campaignId), { recursive: true, force: true });
    }
    await prisma.$disconnect();
  }
}

void main();
