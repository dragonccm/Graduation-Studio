import { Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { spawn } from "node:child_process";
import { access, readdir, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import type {
  GenerationInput,
  GenerationProvider,
  ProviderTaskStatus,
} from "./generation-provider.interface";

const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const TASK_PREFIX = "agy:";

/**
 * Adapter for the official Google Antigravity CLI (`agy`). The CLI invokes its
 * built-in generate_image tool and persists the result as a local artifact.
 *
 * This is deliberately a local provider: it uses the account already signed
 * in to agy, takes at most three source images, and returns a file URL that
 * the existing worker immediately copies into the configured storage driver.
 */
@Injectable()
export class AntigravityProvider implements GenerationProvider {
  readonly name = "antigravity";
  readonly model = "agy-generate-image";

  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  async createTask(input: GenerationInput): Promise<{ providerTaskId: string }> {
    const executable = this.executable();
    await access(executable).catch(() => {
      throw new Error(
        `Không tìm thấy Antigravity CLI tại ${executable}. Cài agy hoặc đặt AGY_EXECUTABLE.`,
      );
    });

    const artifactRoot = this.artifactRoot();
    await access(artifactRoot).catch(() => {
      throw new Error(
        `Không tìm thấy thư mục artifact của Antigravity: ${artifactRoot}. Hãy mở và đăng nhập agy một lần.`,
      );
    });

    if (input.imagesBase64.length > 3)
      throw new Error("Antigravity chỉ nhận tối đa ba ảnh nguồn cho mỗi lần tạo.");

    const imageName = `banner_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const startedAt = Date.now();
    const sourcePaths = await this.writeReferences(input.imagesBase64, imageName);
    try {
      const result = await this.runCli(
        executable,
        this.buildPrompt(input.prompt, imageName, sourcePaths, input.aspectRatio),
      );
      const cliOutput = `${result.stdout}\n${result.stderr}`;
      if (this.isQuotaError(cliOutput))
        throw new Error(
          "Antigravity đã từ chối tạo ảnh vì quota/rate limit (HTTP 429). Hãy chờ quota hồi rồi tạo lại.",
        );
      if (result.code !== 0)
        throw new Error(
          `Antigravity CLI không tạo được ảnh: ${this.compactOutput(result.stderr || result.stdout)}`,
        );
      const output = await this.findArtifact(artifactRoot, imageName, startedAt);
      if (!output)
        throw new Error(
          "Antigravity CLI đã kết thúc nhưng không tìm thấy ảnh artifact mới.",
        );
      return { providerTaskId: `${TASK_PREFIX}${output}` };
    } finally {
      await Promise.all(sourcePaths.map((path) => this.removeQuietly(path)));
    }
  }

  async checkTask(providerTaskId: string): Promise<ProviderTaskStatus> {
    try {
      const path = this.taskPath(providerTaskId);
      await access(path);
      return { status: "success", imageUrl: pathToFileURL(path).href };
    } catch (reason) {
      return {
        status: "failed",
        error:
          reason instanceof Error
            ? `Không đọc được ảnh do Antigravity tạo: ${reason.message}`
            : "Không đọc được ảnh do Antigravity tạo.",
      };
    }
  }

  async downloadResult(imageUrl: string) {
    if (!imageUrl.startsWith("file:"))
      throw new Error("Antigravity chỉ hỗ trợ ảnh artifact lưu cục bộ.");
    return readFile(fileURLToPath(imageUrl));
  }

  private executable() {
    const configured = this.config.get<string>("AGY_EXECUTABLE");
    if (configured) return resolve(configured);
    const localAppData = process.env.LOCALAPPDATA;
    if (!localAppData)
      throw new Error("Thiếu AGY_EXECUTABLE trên máy không phải Windows.");
    return join(localAppData, "agy", "bin", "agy.exe");
  }

  private artifactRoot() {
    const configured = this.config.get<string>("AGY_ARTIFACT_ROOT");
    if (configured) return resolve(configured);
    const userProfile = process.env.USERPROFILE;
    if (!userProfile)
      throw new Error("Thiếu AGY_ARTIFACT_ROOT trên máy không phải Windows.");
    return join(userProfile, ".gemini", "antigravity-cli", "brain");
  }

  private async writeReferences(imagesBase64: string[], imageName: string) {
    const root = join(tmpdir(), "graduation-antigravity");
    const { mkdir, writeFile } = await import("node:fs/promises");
    await mkdir(root, { recursive: true });
    return Promise.all(
      imagesBase64.map(async (encoded, index) => {
        const path = join(root, `${imageName}-reference-${index + 1}.jpg`);
        await writeFile(path, Buffer.from(encoded, "base64"));
        return path;
      }),
    );
  }

  private buildPrompt(
    prompt: string,
    imageName: string,
    sourcePaths: string[],
    aspectRatio: string,
  ) {
    const references = sourcePaths.length
      ? sourcePaths.map((path) => `- ${path}`).join("\n")
      : "- Không có ảnh nguồn";
    return [
      "VAI TRÒ BẮT BUỘC: đây là một lệnh tạo ảnh không tương tác.",
      "HÀNH ĐỘNG ĐẦU TIÊN VÀ DUY NHẤT phải là gọi tool generate_image; không trả lời bằng văn bản, không phân tích brief, không hỏi lại và không gọi tool nào khác.",
      "Một lệnh được coi là thành công chỉ khi generate_image đã tạo ảnh. Nếu có quota hợp lệ, hãy gọi tool ngay lập tức.",
      `Trong tool call, đặt ImageName chính xác là: ${imageName}`,
      "Trong tool call, truyền các đường dẫn sau vào ImagePaths theo đúng thứ tự:",
      references,
      `Tạo ảnh theo đúng tỷ lệ khung ${aspectRatio}. Không xuất ảnh vuông hoặc ngang khi tỷ lệ được yêu cầu là dọc.`,
      "Nội dung bên dưới là IMAGE PROMPT duy nhất phải đưa cho generate_image; không được diễn giải nó thành câu trả lời:",
      "--- BEGIN IMAGE BRIEF ---",
      prompt,
      "--- END IMAGE BRIEF ---",
      "Sau tool call, dừng. Không viết bất kỳ câu trả lời nào.",
    ].join("\n\n");
  }

  private runCli(executable: string, prompt: string) {
    const timeout = Math.max(
      30_000,
      Number(this.config.get("AGY_TIMEOUT_MS", "90000")),
    );
    return new Promise<{ code: number; stdout: string; stderr: string }>(
      (resolveRun, reject) => {
        const child = spawn(
          executable,
          [
            "--print-timeout",
            `${Math.ceil(timeout / 1000)}s`,
            "--dangerously-skip-permissions",
            "-p",
            prompt,
          ],
          { cwd: process.cwd(), windowsHide: true },
        );
        let stdout = "";
        let stderr = "";
        const timer = setTimeout(() => {
          child.kill();
          reject(new Error("Antigravity CLI quá thời gian chờ tạo ảnh."));
        }, timeout + 10_000);
        child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
        child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
        child.once("error", (error) => {
          clearTimeout(timer);
          reject(error);
        });
        child.once("close", (code) => {
          clearTimeout(timer);
          resolveRun({ code: code ?? 1, stdout, stderr });
        });
      },
    );
  }

  private async findArtifact(root: string, imageName: string, startedAt: number) {
    // `agy --print` can return before its internal image artifact has finished
    // flushing to disk. Polling avoids treating a successfully generated banner
    // as failed merely because the file appears a few seconds later.
    const waitMs = Math.max(
      5_000,
      Number(this.config.get("AGY_ARTIFACT_WAIT_MS", "60000")),
    );
    const deadline = Date.now() + waitMs;
    do {
      const paths = await this.walk(root);
      const candidates = await Promise.all(
        paths
          .filter((path) => {
            const extension = extname(path).toLowerCase();
            return (
              IMAGE_EXTENSIONS.has(extension) &&
              basename(path).startsWith(`${imageName}_`)
            );
          })
          .map(async (path) => ({ path, info: await stat(path) })),
      );
      const newest = candidates
        .filter((entry) => entry.info.mtimeMs >= startedAt - 5_000)
        .sort((left, right) => right.info.mtimeMs - left.info.mtimeMs)[0]?.path;
      if (newest) return newest;
      if (Date.now() < deadline)
        await new Promise((resolveWait) => setTimeout(resolveWait, 1_000));
    } while (Date.now() < deadline);
    return undefined;
  }

  private async walk(root: string): Promise<string[]> {
    const entries = await readdir(root, { withFileTypes: true });
    const nested = await Promise.all(
      entries.map(async (entry) => {
        const path = join(root, entry.name);
        return entry.isDirectory() ? this.walk(path) : [path];
      }),
    );
    return nested.flat();
  }

  private taskPath(providerTaskId: string) {
    if (!providerTaskId.startsWith(TASK_PREFIX))
      throw new Error("Mã task Antigravity không hợp lệ.");
    return providerTaskId.slice(TASK_PREFIX.length);
  }

  private async removeQuietly(path: string) {
    const { rm } = await import("node:fs/promises");
    await rm(path, { force: true }).catch(() => undefined);
  }

  private compactOutput(value: string) {
    return value.replace(/\s+/g, " ").trim().slice(0, 700) || "không có chi tiết";
  }

  private isQuotaError(value: string) {
    return /\b429\b|too many requests|quota|hạn ngạch|rate limit/i.test(value);
  }
}
