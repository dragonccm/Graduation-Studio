import { Inject, Injectable } from "@nestjs/common";
import type {
  GenerationInput,
  GenerationProvider,
  ProviderTaskStatus,
} from "./generation-provider.interface";
import { AntigravityProvider } from "./antigravity.provider";
import { ImageFxProvider } from "./imagefx.provider";

type PendingTask = {
  input: GenerationInput;
  startedAt: number;
  fallbackTaskId?: string;
};

/** ImageFX first; a failed provider task is regenerated locally through agy. */
@Injectable()
export class FallbackProvider implements GenerationProvider {
  readonly name = "imagefx-with-antigravity-fallback";
  readonly model = "NARWHAL / agy-generate-image";
  private readonly pending = new Map<string, PendingTask>();

  constructor(
    @Inject(ImageFxProvider) private readonly imageFx: ImageFxProvider,
    @Inject(AntigravityProvider)
    private readonly antigravity: AntigravityProvider,
  ) {}

  async createTask(input: GenerationInput) {
    try {
      const task = await this.imageFx.createTask(input);
      this.pending.set(task.providerTaskId, { input, startedAt: Date.now() });
      return task;
    } catch {
      return this.antigravity.createTask(input);
    }
  }

  async checkTask(providerTaskId: string): Promise<ProviderTaskStatus> {
    if (providerTaskId.startsWith("agy:"))
      return this.antigravity.checkTask(providerTaskId);
    const saved = this.pending.get(providerTaskId);
    if (saved?.fallbackTaskId)
      return this.antigravity.checkTask(saved.fallbackTaskId);
    // ImageFX may keep a task PENDING after a captcha/self-heal failure. Do not
    // let that task occupy the only sequential worker indefinitely.
    if (saved && Date.now() - saved.startedAt >= this.imageFxWaitMs())
      return this.startFallback(
        providerTaskId,
        saved,
        "ImageFX quá thời gian chờ phản hồi",
      );
    try {
      const result = await this.imageFx.checkTask(providerTaskId);
      if (result.status !== "failed" || !saved) return result;
      return this.startFallback(providerTaskId, saved, result.error);
    } catch (reason) {
      // Sau khi backend khởi động lại, Map trong bộ nhớ không còn nhưng task
      // ImageFX vẫn có thể đang chạy. Lỗi kết nối lúc này là tạm thời, không
      // được đổi thành failed rồi xóa mediaId.
      if (!saved) throw reason;
      return this.startFallback(
        providerTaskId,
        saved,
        reason instanceof Error ? reason.message : "ImageFX không phản hồi.",
      );
    }
  }

  async downloadResult(imageUrl: string) {
    return imageUrl.startsWith("file:")
      ? this.antigravity.downloadResult(imageUrl)
      : this.imageFx.downloadResult(imageUrl);
  }

  private async startFallback(
    primaryTaskId: string,
    saved: PendingTask | undefined,
    primaryError: string,
  ): Promise<ProviderTaskStatus> {
    if (!saved)
      return {
        status: "failed",
        error: `${primaryError} Không còn dữ liệu nguồn để chuyển sang Antigravity; hãy tạo lại lô.`,
      };
    try {
      const task = await this.antigravity.createTask(saved.input);
      saved.fallbackTaskId = task.providerTaskId;
      this.pending.set(primaryTaskId, saved);
      return this.antigravity.checkTask(task.providerTaskId);
    } catch (reason) {
      return {
        status: "failed",
        error: `${primaryError} Fallback Antigravity cũng lỗi: ${reason instanceof Error ? reason.message : "không xác định"}`,
      };
    }
  }

  private imageFxWaitMs() {
    return Math.max(
      15_000,
      Number(process.env.IMAGEFX_FALLBACK_AFTER_MS ?? "90000"),
    );
  }
}
