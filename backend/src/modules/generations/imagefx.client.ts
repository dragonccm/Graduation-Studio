import {
  Inject,
  Injectable,
  InternalServerErrorException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

export type CreateResponse = { ok: boolean; mediaId?: string; status?: string };
export type CheckResponse = {
  ok: boolean;
  status: "pending" | "success" | "failed";
  imageUrls?: string[];
  error?: string;
};

@Injectable()
export class ImageFxClient {
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  async create(
    prompt: string,
    imagesBase64: string[],
    aspectRatio: string,
  ): Promise<CreateResponse> {
    return this.request<CreateResponse>("/api/image-task/create", {
      prompt,
      imagesBase64,
      aspectRatio: this.mapAspectRatio(aspectRatio),
      modelKey: "NARWHAL",
      numOutputs: 1,
    });
  }

  async check(mediaId: string): Promise<CheckResponse> {
    return this.request<CheckResponse>("/api/image-task/check", { mediaId });
  }

  async download(imageUrl: string): Promise<ArrayBuffer> {
    const response = await this.fetchWithTimeout(`${this.getApiBaseUrl()}/api/download-image`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ imageUrl }),
    });
    if (!response.ok)
      throw new InternalServerErrorException(
        `Image download failed: ${response.status}`,
      );
    return response.arrayBuffer();
  }

  private async request<T>(path: string, body: object): Promise<T> {
    const response = await this.fetchWithTimeout(`${this.getApiBaseUrl()}${path}`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify(body),
    });
    if (!response.ok)
      throw new InternalServerErrorException(
        `Image provider failed: ${response.status}`,
      );
    return response.json() as Promise<T>;
  }

  private async fetchWithTimeout(url: string, init: RequestInit) {
    const timeoutMs = Math.max(
      1_000,
      Number(this.config.get("IMAGEFX_HTTP_TIMEOUT_MS", "30000")),
    );
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } catch (reason) {
      const detail = reason instanceof Error ? reason.message : "unknown error";
      throw new InternalServerErrorException(
        `Image provider temporarily unavailable: ${detail}`,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private getApiBaseUrl() {
    return this.config.get<string>("IMAGEFX_API_URL") || "http://localhost:3069";
  }

  private headers() {
    const apiKey = this.config.getOrThrow<string>("API_KEY");
    return { "content-type": "application/json", "X-Api-Key": apiKey };
  }

  private mapAspectRatio(value: string) {
    if (value === "4:3") return "IMAGE_ASPECT_RATIO_LANDSCAPE_FOUR_THREE";
    if (value === "1:1") return "IMAGE_ASPECT_RATIO_SQUARE";
    return "IMAGE_ASPECT_RATIO_PORTRAIT_THREE_FOUR";
  }
}
