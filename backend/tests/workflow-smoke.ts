import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";
import { authenticate, request } from "./api-test-client";

const workspace = join(__dirname, "../..");
const firstImage = "SMOKE001.jpg";
const secondImage = "SMOKE002.jpg";
// Fixture riêng của bộ test: thư mục template/ là asset của trường và thay đổi
// theo thiết kế, không được để bài test phụ thuộc vào nó.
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
      body: JSON.stringify({
        name: "Kiểm thử quy trình",
        faculty: "Khoa kiểm thử",
        prompt: "Keep the face accurate and use the reference layout.",
        aspectRatio: "3:4",
      }),
    });
    campaignId = campaign.id;
    const imported = await request<{ count: number }>(
      `/campaigns/${campaignId}/students/import`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          consentSource: "workflow-smoke-test",
          students: [
            {
              studentCode: "SMOKE001",
              fullName: "Sinh viên Một",
              className: "TEST",
              consentConfirmed: true,
              blouseFileName: firstImage,
              graduationFileName: firstImage,
            },
            {
              studentCode: "SMOKE002",
              fullName: "Sinh viên Hai",
              className: "TEST",
              consentConfirmed: true,
              blouseFileName: secondImage,
              graduationFileName: secondImage,
            },
          ],
        }),
      },
    );
    const templateForm = await imageForm([firstImage]);
    const templateFile = templateForm.get("files");
    const singleTemplateForm = new FormData();
    if (templateFile) singleTemplateForm.append("file", templateFile);
    await request(`/campaigns/${campaignId}/assets/template`, {
      method: "POST",
      body: singleTemplateForm,
    });
    for (const role of ["blouse", "graduation"]) {
      const roleForm = await imageForm([`${role}-template.jpg`]);
      const roleFile = roleForm.get("files");
      const singleRoleForm = new FormData();
      if (roleFile) singleRoleForm.append("file", roleFile);
      await request(`/campaigns/${campaignId}/assets/templates/${role}`, {
        method: "POST",
        body: singleRoleForm,
      });
    }
    const blouse = await request<{ matchedCount: number }>(
      `/campaigns/${campaignId}/assets/blouse`,
      { method: "POST", body: await imageForm([firstImage, secondImage]) },
    );
    const graduation = await request<{ matchedCount: number }>(
      `/campaigns/${campaignId}/assets/graduation`,
      { method: "POST", body: await imageForm([firstImage, secondImage]) },
    );
    const batches = await request<Array<{ id: string; totalJobs: number }>>(
      `/campaigns/${campaignId}/batches`,
      { method: "POST" },
    );
    if (
      imported.count !== 2 ||
      blouse.matchedCount !== 2 ||
      graduation.matchedCount !== 2 ||
      batches.length !== 1 ||
      batches[0].totalJobs !== 2
    )
      throw new Error("Kết quả smoke test không đúng số lượng mong đợi.");
    console.log(
      JSON.stringify({
        status: "ok",
        imported: imported.count,
        blouse: blouse.matchedCount,
        graduation: graduation.matchedCount,
        batches: batches.length,
        jobs: batches[0].totalJobs,
      }),
    );
  } finally {
    if (campaignId)
      await prisma.campaign
        .delete({ where: { id: campaignId } })
        .catch(() => undefined);
    if (campaignId)
      await rm(join(workspace, "uploads", campaignId), {
        recursive: true,
        force: true,
      });
    await prisma.$disconnect();
  }
}

void main();
