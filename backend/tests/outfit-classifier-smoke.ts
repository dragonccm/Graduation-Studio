/**
 * Kiểm tra bộ nhận diện áo chạy thật qua ứng dụng: đọc ảnh từ storage, gọi
 * model, ghi nhãn vào database. Cần OUTFIT_CLASSIFIER_URL trỏ tới một endpoint
 * đang sống, nên tách khỏi test:api để bộ test chính không phụ thuộc hạ tầng
 * inference.
 */
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { AssetRole, PrismaClient } from "@prisma/client";
import { authenticate, request } from "./api-test-client";

const workspace = join(__dirname, "../..");
// Fixture là ảnh chân dung thật mặc áo blouse trắng, nên bài test khẳng định
// được nhãn cụ thể chứ không chỉ khẳng định "có gọi được model".
const sampleImage = join(__dirname, "fixtures", "portrait.jpg");
const prisma = new PrismaClient();

type Overview = {
  classifier: { name: string; available: boolean };
  unlabelledPhotos: number;
};

function check(condition: unknown, message: string) {
  if (!condition) throw new Error(`Sai kỳ vọng: ${message}`);
}

async function main() {
  let campaignId = "";
  const started = Date.now();
  try {
    await authenticate();
    const campaign = await request<{ id: string }>("/campaigns", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Kiểm thử nhận diện áo",
        faculty: "Khoa kiểm thử",
        prompt: "test",
        aspectRatio: "3:4",
      }),
    });
    campaignId = campaign.id;
    await request(`/campaigns/${campaignId}/students/import`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        consentSource: "classifier-smoke-test",
        students: [
          {
            studentCode: "CLASSIFY001",
            fullName: "Sinh viên kiểm thử",
            className: "TEST",
            consentConfirmed: true,
          },
        ],
      }),
    });

    const content = await readFile(sampleImage);
    const form = new FormData();
    form.append("files", new Blob([content], { type: "image/jpeg" }), "CLASSIFY001.jpg");
    await request(`/campaigns/${campaignId}/assets/unclassified`, {
      method: "POST",
      body: form,
    });

    const before = await request<Overview>(
      `/campaigns/${campaignId}/outfits/overview`,
    );
    check(before.classifier.available, "chưa cấu hình được bộ nhận diện áo");
    check(before.unlabelledPhotos === 1, "phải có đúng 1 ảnh chờ nhận diện");

    const result = await request<{
      scanned: number;
      labelled: number;
      undecided: number;
      failed: number;
    }>(`/campaigns/${campaignId}/outfits/classify`, { method: "POST" });
    check(result.scanned === 1, `quét 1 ảnh, nhận ${result.scanned}`);
    check(result.failed === 0, `không được có ảnh lỗi, nhận ${result.failed}`);

    const asset = await prisma.asset.findFirstOrThrow({
      where: { campaignId, studentId: { not: null } },
      select: { role: true, classifiedBy: true, classificationConfidence: true },
    });
    // Fixture là người mặc áo blouse trắng, nên nhãn đúng phải là BLOUSE. Đây
    // là phép thử chất lượng thật của bộ nhận diện, không chỉ thử đường ống.
    check(
      asset.role === AssetRole.BLOUSE,
      `ảnh người mặc blouse trắng phải được nhận là BLOUSE, nhận ${asset.role}`,
    );
    check(
      asset.classifiedBy === "ai",
      `nhãn phải do AI đặt, nhận classifiedBy=${asset.classifiedBy}`,
    );
    check(
      asset.classificationConfidence !== null,
      "nhãn do AI đặt phải kèm điểm tin cậy",
    );

    console.log(
      JSON.stringify({
        status: "ok",
        model: before.classifier.name,
        role: asset.role,
        classifiedBy: asset.classifiedBy,
        confidence: asset.classificationConfidence,
        labelled: result.labelled,
        undecided: result.undecided,
        elapsedMs: Date.now() - started,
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
