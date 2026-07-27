import { Inject, Injectable } from "@nestjs/common";
import { ImageFxClient } from "../imagefx.client";
import type {
  GenerationInput,
  GenerationProvider,
  ProviderTaskStatus,
} from "./generation-provider.interface";

@Injectable()
export class ImageFxProvider implements GenerationProvider {
  readonly name = "imagefx";
  readonly model = "NARWHAL";

  constructor(@Inject(ImageFxClient) private readonly client: ImageFxClient) {}

  async createTask(input: GenerationInput) {
    const result = await this.client.create(
      input.prompt,
      input.imagesBase64,
      input.aspectRatio,
    );
    if (!result.ok || !result.mediaId)
      throw new Error("API tạo ảnh không trả về mediaId.");
    return { providerTaskId: result.mediaId };
  }

  async checkTask(providerTaskId: string): Promise<ProviderTaskStatus> {
    const result = await this.client.check(providerTaskId);
    if (result.status === "success" && result.imageUrls?.[0])
      return { status: "success", imageUrl: result.imageUrls[0] };
    if (result.status === "failed")
      return {
        status: "failed",
        error: result.error ?? "API tạo ảnh báo thất bại.",
      };
    return { status: "pending" };
  }

  async downloadResult(imageUrl: string) {
    return Buffer.from(await this.client.download(imageUrl));
  }
}
