import { copyFile, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { GenerationStatus, PrismaClient } from "@prisma/client";
import { authenticate, request } from "./api-test-client";

const workspace = join(__dirname, "../..");
const uploadsRoot = join(workspace, "uploads");
const firstImage = "E2E001.jpg";
const secondImage = "E2E002.jpg";
const fixture = join(__dirname, "fixtures", "portrait.jpg");
const prisma = new PrismaClient();

async function imageForm(names: string[]) {
  const content = await readFile(fixture);
  const form = new FormData();
  for (const name of names)
    form.append("files", new Blob([content], { type: "image/jpeg" }), name);
  return form;
}

async function main() {
  let campaignId = "";
  try {
    await authenticate();
    const campaign = await request<{ id: string }>("/campaigns", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Kiểm thử E2E tạo ảnh", faculty: "Khoa kiểm thử", prompt: "Create one professional graduation banner. Preserve the student's exact face. Combine the white medical blouse and graduation gown from the reference photos. Follow the composition and visual style of the template image. Do not add text.", aspectRatio: "3:4" }),
    });
    campaignId = campaign.id;
    await request(`/campaigns/${campaignId}/students/import`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ consentSource: "generation-e2e-test", students: [{ studentCode: "E2E001", fullName: "Sinh viên kiểm thử", className: "E2E", consentConfirmed: true, blouseFileName: firstImage, graduationFileName: secondImage }] }),
    });
    const templateSource = (await imageForm([firstImage])).get("files");
    const templateForm = new FormData();
    if (templateSource) templateForm.append("file", templateSource);
    await request(`/campaigns/${campaignId}/assets/template`, { method: "POST", body: templateForm });
    await request(`/campaigns/${campaignId}/assets/blouse`, { method: "POST", body: await imageForm([firstImage]) });
    await request(`/campaigns/${campaignId}/assets/graduation`, { method: "POST", body: await imageForm([secondImage]) });
    await request(`/campaigns/${campaignId}/batches`, { method: "POST" });
    await request(`/campaigns/${campaignId}/batches/start`, { method: "POST" });

    let status: GenerationStatus | undefined;
    let job = await prisma.generationJob.findFirstOrThrow({ where: { campaignId } });
    for (let attempt = 0; attempt < 180; attempt += 1) {
      job = await prisma.generationJob.findUniqueOrThrow({ where: { id: job.id } });
      if (job.status !== status) { status = job.status; console.log(`GENERATION_STATUS=${status}`); }
      if (job.status === GenerationStatus.REVIEW_REQUIRED || job.status === GenerationStatus.FAILED) break;
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
    if (job.status !== GenerationStatus.REVIEW_REQUIRED || !job.outputPath) throw new Error(`Worker không tạo được ảnh: ${job.status} ${job.error ?? ""}`);
    await copyFile(join(uploadsRoot, job.outputPath), join(uploadsRoot, "e2e-banner-result.jpg"));

    const reviewQueue = await request<{ items: Array<{ id: string }> }>(`/campaigns/${campaignId}/reviews?reviewer=E2E&tier=quick&page=1&pageSize=50`);
    const reviewId = reviewQueue.items[0]?.id;
    if (!reviewId) throw new Error("Ảnh không xuất hiện trong hàng duyệt.");
    await request(`/reviews/${reviewId}/claim`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reviewer: "E2E" }) });
    await request(`/reviews/${reviewId}/decision`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reviewer: "E2E", decision: "APPROVED" }) });
    const exported = await request<{ files: number; url: string }>(`/campaigns/${campaignId}/exports`, { method: "POST" });
    const exportRelativePath = decodeURIComponent(exported.url.replace(/^\/files\//, ""));
    await copyFile(join(uploadsRoot, exportRelativePath), join(uploadsRoot, "e2e-approved-export.zip"));
    console.log(JSON.stringify({ status: "ok", generation: job.status, output: "uploads/e2e-banner-result.jpg", export: "uploads/e2e-approved-export.zip", exportedFiles: exported.files }));
  } finally {
    if (campaignId) await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
    if (campaignId) await rm(join(uploadsRoot, campaignId), { recursive: true, force: true });
    await prisma.$disconnect();
  }
}

void main();
