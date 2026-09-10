import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import sharp from "sharp";
import { createWriteStream, existsSync } from "node:fs";
import { mkdir, readdir, readFile, unlink, writeFile } from "node:fs/promises";
import { extname, isAbsolute, join, relative, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { ImageFxClient } from "../generations/imagefx.client";

const execFileAsync = promisify(execFile);
const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
/** PATH may resolve GNU tar (e.g. Git for Windows) ahead of it; GNU tar misparses "C:\..." as a remote host:path. */
const WINDOWS_SYSTEM_TAR = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
const TAR_BIN = process.platform === "win32" && existsSync(WINDOWS_SYSTEM_TAR) ? WINDOWS_SYSTEM_TAR : "tar";

type Run = {
  id: string;
  createdAt: string;
  status: "extracting" | "processing" | "completed" | "failed";
  sourceCount: number;
  completed: number;
  failed: number;
  inputFolder: string;
  outputFolder: string;
  error?: string;
  samples: Array<{ name: string; originalUrl: string; repairedUrl: string }>;
};

/** Batch LED banding repair. Input and output intentionally live beside the user-provided failed_img folder. */
@Injectable()
export class LedRepairService {
  private readonly logger = new Logger(LedRepairService.name);
  private readonly root = this.resolveRoot();
  private readonly runs = new Map<string, Run>();

  constructor(@Inject(ImageFxClient) private readonly imageFx: ImageFxClient) {}

  async uploadZip(request: FastifyRequest) {
    const part = await request.file();
    if (!part) throw new BadRequestException("Hãy chọn một tệp ZIP ảnh.");
    if (extname(part.filename).toLowerCase() !== ".zip")
      throw new BadRequestException("Chỉ nhận tệp .zip.");

    const id = `${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${randomUUID().slice(0, 8)}`;
    const inputFolder = `import-${id}`;
    const outputFolder = `processed-${id}`;
    const inputPath = join(this.root, inputFolder);
    const outputPath = join(this.root, outputFolder);
    const zipPath = join(this.root, `.upload-${id}.zip`);
    await mkdir(inputPath, { recursive: true });
    await mkdir(outputPath, { recursive: true });
    await pipeline(part.file, createWriteStream(zipPath));

    const run: Run = { id, createdAt: new Date().toISOString(), status: "extracting", sourceCount: 0, completed: 0, failed: 0, inputFolder, outputFolder, samples: [] };
    this.runs.set(id, run);
    void this.extractAndProcess(run, zipPath, inputPath, outputPath);
    return this.publicRun(run);
  }

  async listRuns() {
    await this.hydrateRuns();
    return [...this.runs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((run) => this.publicRun(run));
  }

  async getRun(id: string) {
    await this.hydrateRuns();
    const run = this.runs.get(id);
    if (!run) throw new NotFoundException("Không tìm thấy lượt xử lý này.");
    return this.publicRun(run);
  }

  private async extractAndProcess(run: Run, zipPath: string, inputPath: string, outputPath: string) {
    try {
      const listed = await execFileAsync(TAR_BIN, ["-tf", zipPath], { maxBuffer: 20 * 1024 * 1024 });
      const entries = listed.stdout.split(/\r?\n/).filter(Boolean);
      if (!entries.length) throw new Error("ZIP không có tệp nào.");
      if (entries.some((entry) => isAbsolute(entry) || entry.split(/[\\/]+/).includes("..")))
        throw new Error("ZIP chứa đường dẫn không an toàn.");
      await execFileAsync(TAR_BIN, ["-xf", zipPath, "-C", inputPath], { maxBuffer: 20 * 1024 * 1024 });
      await unlink(zipPath).catch(() => undefined);
      const files = await this.findImages(inputPath);
      if (!files.length) throw new Error("Không tìm thấy ảnh JPG, PNG hoặc WEBP trong ZIP.");
      run.status = "processing";
      run.sourceCount = files.length;
      await this.persist(run);

      // Sequential protects the machine from exhausting RAM with full-resolution photos.
      for (const source of files) {
        const targetName = this.outputName(source, inputPath);
        try {
          const targetPath = join(outputPath, targetName);
          await this.repairWithAi(source, targetPath);
          run.completed += 1;
          if (run.samples.length < 12) run.samples.push({
            name: targetName,
            originalUrl: `/led-repair-files/${run.inputFolder}/${relative(inputPath, source).replaceAll("\\", "/")}`,
            repairedUrl: `/led-repair-files/${run.outputFolder}/${targetName}`,
          });
        } catch (error) {
          const reason = error instanceof Error ? error.message : "unknown error";
          this.logger.warn(`AI repair failed for ${targetName}: ${reason}`);
          run.failed += 1;
        }
        if ((run.completed + run.failed) % 5 === 0 || run.completed + run.failed === run.sourceCount) await this.persist(run);
      }
      run.status = "completed";
      await this.persist(run);
    } catch (error) {
      run.status = "failed";
      run.error = error instanceof Error ? error.message : "Không thể xử lý ZIP.";
      await this.persist(run);
      await unlink(zipPath).catch(() => undefined);
    }
  }

  /** AI repair is intentionally non-destructive: it writes a new review copy only. */
  private async repairWithAi(source: string, target: string) {
    const original = await readFile(source);
    const metadata = await sharp(original, { limitInputPixels: false }).metadata();
    const aspectRatio = (metadata.width ?? 1) >= (metadata.height ?? 1) ? "4:3" : "3:4";
    const prompt = [
      "This is a real graduation ceremony photograph.",
      "Remove the horizontal rolling-shutter / LED scanline bands only from the large LED display in the background.",
      "The LED display must become smooth and clean while retaining its existing Vietnamese text, logos, portrait, colours, layout and perspective as faithfully as possible.",
      "CRITICAL INVARIANTS: preserve the complete original photo outside the LED display: all real people, faces, identity, pose, clothing, diploma, flowers, chairs, wall, signs, floor, lighting, camera angle and composition. Do not crop. Do not add or remove objects. Do not invent text. No watermark.",
    ].join(" ");
    const task = await this.imageFx.create(prompt, [original.toString("base64")], aspectRatio);
    const deadline = Date.now() + 4 * 60_000;
    while (Date.now() < deadline) {
      const state = await this.imageFx.check(task.mediaId!);
      if (state.status === "success" && state.imageUrls?.[0]) {
        const result = Buffer.from(await this.imageFx.download(state.imageUrls[0]));
        await sharp(result, { limitInputPixels: false }).jpeg({ quality: 96, chromaSubsampling: "4:4:4" }).toFile(target);
        return;
      }
      if (state.status === "failed") throw new Error(state.error ?? "ImageFX không thể phục hồi ảnh này.");
      await new Promise((resolveWait) => setTimeout(resolveWait, 2_000));
    }
    throw new Error("ImageFX quá thời gian chờ phục hồi ảnh.");
  }

  private async findImages(directory: string): Promise<string[]> {
    const entries = await readdir(directory, { withFileTypes: true });
    const nested = await Promise.all(entries.map(async (entry) => entry.isDirectory() ? this.findImages(join(directory, entry.name)) : IMAGE_EXTENSIONS.has(extname(entry.name).toLowerCase()) ? [join(directory, entry.name)] : []));
    return nested.flat();
  }

  private outputName(source: string, inputPath: string) {
    const stem = relative(inputPath, source).replace(/[\\/]/g, "__").replace(extname(source), "");
    return `${stem}_led-fixed.jpg`;
  }

  private async persist(run: Run) {
    await writeFile(join(this.root, run.outputFolder, "manifest.json"), JSON.stringify(run, null, 2));
  }

  /** Restore completed runs after a backend restart so the web review page remains useful. */
  private async hydrateRuns() {
    const folders = await readdir(this.root, { withFileTypes: true }).catch(() => []);
    await Promise.all(folders.filter((entry) => entry.isDirectory() && entry.name.startsWith("processed-")).map(async (entry) => {
      const manifest = join(this.root, entry.name, "manifest.json");
      try {
        const parsed = JSON.parse(await readFile(manifest, "utf8")) as Run;
        if (parsed.id && parsed.outputFolder === entry.name && !this.runs.has(parsed.id)) this.runs.set(parsed.id, parsed);
      } catch { /* A partially-created folder is not a visible run yet. */ }
    }));
  }

  private publicRun(run: Run) {
    return { ...run, outputPath: join(this.root, run.outputFolder) };
  }

  private resolveRoot() {
    const workspace = process.cwd().toLowerCase().endsWith("backend") ? resolve(process.cwd(), "..") : process.cwd();
    return resolve(workspace, "failed_img");
  }
}
