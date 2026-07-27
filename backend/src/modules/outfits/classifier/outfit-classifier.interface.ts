import type { AssetRole } from "@prisma/client";

/** UNCLASSIFIED nghĩa là bộ phân loại không kết luận được, không phải một loại áo. */
export type OutfitLabel = Extract<
  AssetRole,
  "BLOUSE" | "GRADUATION" | "CASUAL" | "UNCLASSIFIED"
>;

export type OutfitClassification = {
  outfit: OutfitLabel;
  confidence: number;
};

export interface OutfitClassifier {
  readonly name: string;
  /** false khi chưa cấu hình được model; mọi ảnh sẽ chờ người gán nhãn. */
  readonly available: boolean;
  classify(imageBase64: string, mimeType: string): Promise<OutfitClassification>;
}
