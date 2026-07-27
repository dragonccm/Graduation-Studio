import { Injectable } from "@nestjs/common";
import type {
  GenerationInput,
  GenerationProvider,
  ProviderTaskStatus,
} from "./generation-provider.interface";

@Injectable()
export class GeminiProvider implements GenerationProvider {
  readonly name = "gemini";
  readonly model = "gemini-image";

  createTask(_input: GenerationInput): Promise<{ providerTaskId: string }> {
    throw new Error("GeminiProvider chưa được cấu hình GEMINI_API_KEY.");
  }

  checkTask(_providerTaskId: string): Promise<ProviderTaskStatus> {
    throw new Error("GeminiProvider chưa được cấu hình GEMINI_API_KEY.");
  }

  downloadResult(_imageUrl: string): Promise<Buffer> {
    throw new Error("GeminiProvider chưa được cấu hình GEMINI_API_KEY.");
  }
}
