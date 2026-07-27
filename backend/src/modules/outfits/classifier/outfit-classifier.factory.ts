import { Inject, Injectable } from "@nestjs/common";
import { ManualOutfitClassifier } from "./manual-outfit.classifier";
import { OpenAiCompatibleOutfitClassifier } from "./openai-compatible-outfit.classifier";
import type { OutfitClassifier } from "./outfit-classifier.interface";

@Injectable()
export class OutfitClassifierFactory {
  constructor(
    @Inject(OpenAiCompatibleOutfitClassifier)
    private readonly model: OpenAiCompatibleOutfitClassifier,
    @Inject(ManualOutfitClassifier)
    private readonly manual: ManualOutfitClassifier,
  ) {}

  /**
   * Chọn theo cấu hình thực tế chứ không theo một biến bật/tắt riêng: có
   * endpoint và model thì AI đề xuất nhãn, chưa có thì người vận hành gán nhãn.
   * Không phải sửa code.
   */
  get(): OutfitClassifier {
    return this.model.available ? this.model : this.manual;
  }
}
