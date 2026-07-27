import { Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { GenerationProvider } from "./generation-provider.interface";
import { GeminiProvider } from "./gemini.provider";
import { ImageFxProvider } from "./imagefx.provider";
import { AntigravityProvider } from "./antigravity.provider";
import { FallbackProvider } from "./fallback.provider";

@Injectable()
export class ProviderFactory {
  constructor(
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(ImageFxProvider) private readonly imageFx: ImageFxProvider,
    @Inject(GeminiProvider) private readonly gemini: GeminiProvider,
    @Inject(AntigravityProvider)
    private readonly antigravity: AntigravityProvider,
    @Inject(FallbackProvider) private readonly fallback: FallbackProvider,
  ) {}

  get(): GenerationProvider {
    const provider = this.config
      // Local ImageFX is the safe default while external providers are paused.
      .get<string>("GENERATION_PROVIDER", "imagefx")
      .toLowerCase();
    if (provider === "gemini") return this.gemini;
    if (provider === "antigravity") return this.antigravity;
    if (provider === "imagefx") return this.imageFx;
    return this.fallback;
  }
}
