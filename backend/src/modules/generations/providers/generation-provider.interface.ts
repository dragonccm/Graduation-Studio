export type GenerationInput = {
  prompt: string;
  imagesBase64: string[];
  aspectRatio: string;
};

export type ProviderTaskStatus =
  | { status: "pending" }
  | { status: "success"; imageUrl: string }
  | { status: "failed"; error: string };

export interface GenerationProvider {
  readonly name: string;
  readonly model: string;
  createTask(input: GenerationInput): Promise<{ providerTaskId: string }>;
  checkTask(providerTaskId: string): Promise<ProviderTaskStatus>;
  downloadResult(imageUrl: string): Promise<Buffer>;
}
