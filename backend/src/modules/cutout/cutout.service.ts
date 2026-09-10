import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import sharp from "sharp";

export type CutoutOptions = {
  model?: string;
  threshold?: number;
  cleanArea?: number;
  trimShadow?: boolean;
  height?: number;
  crop?: { left: number; top: number; width: number; height: number };
  rotation?: number;
  flipHorizontal?: boolean;
  flipVertical?: boolean;
};

@Injectable()
export class CutoutService {
  private readonly logger = new Logger(CutoutService.name);

  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  enabled() {
    return this.config.get<string>("CUTOUT_ENABLED", "true").trim().toLowerCase() !== "false";
  }

  needsCutout(photoEditPreference: string | null | undefined) {
    void photoEditPreference;
    return true;
  }

  async run(
    inputBuffer: Buffer,
    options?: CutoutOptions,
  ): Promise<{ buffer: Buffer; width: number; height: number }> {
    const python = this.config.get<string>("CUTOUT_PYTHON", "python");
    const script = this.scriptPath();
    const dir = await mkdtemp(join(tmpdir(), "studio-cutout-"));
    const inputPath = join(dir, "in.jpg");
    const outputPath = join(dir, "out.png");
    const timeoutMs = Math.max(
      15_000,
      Number(this.config.get("CUTOUT_TIMEOUT_MS", "120000")),
    );
    try {
      let processedBuffer = inputBuffer;
      if (
        options?.crop ||
        options?.rotation ||
        options?.flipHorizontal ||
        options?.flipVertical
      ) {
        try {
          let pipeline = sharp(inputBuffer);
          const meta = await pipeline.metadata();
          if (options.rotation) {
            pipeline = pipeline.rotate(options.rotation);
          }
          if (options.flipHorizontal) {
            pipeline = pipeline.flop();
          }
          if (options.flipVertical) {
            pipeline = pipeline.flip();
          }
          if (options.crop && meta.width && meta.height) {
            const imgW = meta.width;
            const imgH = meta.height;
            let left = options.crop.left;
            let top = options.crop.top;
            let width = options.crop.width;
            let height = options.crop.height;
            if (left <= 1 && top <= 1 && width <= 1 && height <= 1) {
              left = Math.round(left * imgW);
              top = Math.round(top * imgH);
              width = Math.round(width * imgW);
              height = Math.round(height * imgH);
            }
            left = Math.max(0, Math.min(imgW - 1, Math.round(left)));
            top = Math.max(0, Math.min(imgH - 1, Math.round(top)));
            width = Math.max(1, Math.min(imgW - left, Math.round(width)));
            height = Math.max(1, Math.min(imgH - top, Math.round(height)));
            pipeline = pipeline.extract({ left, top, width, height });
          }
          processedBuffer = await pipeline.toBuffer();
        } catch (err) {
          this.logger.warn(`Failed to apply pre-cutout image transformations: ${err}`);
        }
      }

      await writeFile(inputPath, processedBuffer);
      await this.execPython(python, script, inputPath, outputPath, timeoutMs, options);
      const buffer = await readFile(outputPath);
      const meta = await sharp(buffer).metadata();
      return {
        buffer,
        width: meta.width ?? 0,
        height: meta.height ?? 0,
      };
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private scriptPath() {
    const fromBackend = process.cwd().toLowerCase().endsWith("backend");
    const backendRoot = fromBackend ? process.cwd() : resolve(process.cwd(), "backend");
    return join(backendRoot, "cutout", "run_cutout.py");
  }

  private execPython(
    python: string,
    script: string,
    inputPath: string,
    outputPath: string,
    timeoutMs: number,
    options?: CutoutOptions,
  ) {
    const args = ["--in", inputPath, "--out", outputPath];
    if (options?.model) args.push("--model", options.model);
    if (options?.threshold !== undefined) args.push("--threshold", String(options.threshold));
    if (options?.cleanArea !== undefined) args.push("--clean-area", String(options.cleanArea));
    if (options?.trimShadow !== undefined) args.push("--trim-shadow", options.trimShadow ? "true" : "false");
    if (options?.height !== undefined) args.push("--height", String(options.height));

    return new Promise<void>((resolvePromise, reject) => {
      const child = spawn(
        python,
        [script, ...args],
        {
          env: {
            ...process.env,
            PYTHONUTF8: "1",
            PYTHONIOENCODING: "utf-8",
            CUTOUT_MODEL: options?.model || this.config.get("CUTOUT_MODEL", "isnet-general-use"),
          },
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      let stderr = "";
      child.stderr.on("data", (chunk: Buffer) => {
        stderr += chunk.toString();
      });
      const timer = setTimeout(() => {
        child.kill("SIGTERM");
        reject(new Error(`Cutout timeout sau ${timeoutMs}ms`));
      }, timeoutMs);
      child.on("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (code === 0) resolvePromise();
        else reject(new Error(stderr.trim() || `Cutout exit ${code}`));
      });
    });
  }
}
