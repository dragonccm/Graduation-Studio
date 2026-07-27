import { Injectable } from "@nestjs/common";
import type {
  OutfitClassification,
  OutfitClassifier,
} from "./outfit-classifier.interface";

/**
 * Đường lùi khi chưa cấu hình được model vision: không đoán gì cả, để mọi ảnh
 * chờ người vận hành gán nhãn ở màn hình Ghép áo.
 */
@Injectable()
export class ManualOutfitClassifier implements OutfitClassifier {
  readonly name = "manual";
  readonly available = false;

  async classify(): Promise<OutfitClassification> {
    return { outfit: "UNCLASSIFIED", confidence: 0 };
  }
}
