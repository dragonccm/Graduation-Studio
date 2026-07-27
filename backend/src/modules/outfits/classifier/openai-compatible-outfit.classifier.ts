import { Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type {
  OutfitClassification,
  OutfitClassifier,
  OutfitLabel,
} from "./outfit-classifier.interface";

const LABELS: OutfitLabel[] = [
  "BLOUSE",
  "GRADUATION",
  "CASUAL",
  "UNCLASSIFIED",
];

// Prompt phải mô tả rõ dạng JSON mong muốn. Đo thực tế trên Gemma 4 26B-A4B:
// thiếu mô tả này (chỉ dựa vào response_format) thì model sinh ra chuỗi khoảng
// trắng dài rồi cụt giữa chừng.
const PROMPT = `Người trong ảnh mặc trang phục nào?
- BLOUSE: áo blouse trắng y khoa (áo choàng trắng của ngành y, dược, xét nghiệm)
- GRADUATION: lễ phục tốt nghiệp (áo cử nhân, mũ tốt nghiệp, dây choàng)
- CASUAL: quần áo thường, sơ mi, áo thun, áo khoác
- UNCLASSIFIED: không nhìn rõ trang phục hoặc bạn không chắc chắn

Chỉ trả về JSON: {"outfit": "...", "confidence": 0.0}
confidence từ 0 đến 1. Phân vân giữa hai loại thì trả UNCLASSIFIED.`;

const RESPONSE_FORMAT = {
  type: "json_schema",
  json_schema: {
    name: "outfit",
    schema: {
      type: "object",
      properties: {
        outfit: { type: "string", enum: LABELS },
        confidence: { type: "number" },
      },
      required: ["outfit", "confidence"],
      additionalProperties: false,
    },
  },
};

/**
 * Bộ phân loại chạy trên endpoint tương thích OpenAI, bất kể phía sau là vLLM
 * tự vận hành hay dịch vụ đám mây — đổi nhà cung cấp chỉ là đổi ba biến môi
 * trường, đúng tinh thần lớp trừu tượng ở mục 6 của plan.
 *
 * Ảnh sinh viên không rời khỏi hạ tầng của trường khi trỏ vào stack nội bộ.
 */
@Injectable()
export class OpenAiCompatibleOutfitClassifier implements OutfitClassifier {
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  /** Ghi lại đúng model đã gán nhãn để audit truy được ảnh nào do model nào phân loại. */
  get name() {
    return this.config.get<string>("OUTFIT_CLASSIFIER_MODEL", "");
  }

  get available() {
    return Boolean(this.baseUrl && this.name);
  }

  private get baseUrl() {
    return this.config.get<string>("OUTFIT_CLASSIFIER_URL", "").replace(/\/+$/, "");
  }

  async classify(
    imageBase64: string,
    mimeType: string,
  ): Promise<OutfitClassification> {
    if (!this.available)
      throw new Error(
        "Chưa cấu hình OUTFIT_CLASSIFIER_URL và OUTFIT_CLASSIFIER_MODEL.",
      );
    const key = this.config.get<string>("OUTFIT_CLASSIFIER_KEY", "");
    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(key ? { authorization: `Bearer ${key}` } : {}),
      },
      body: JSON.stringify({
        model: this.name,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: PROMPT },
              {
                type: "image_url",
                image_url: { url: `data:${mimeType};base64,${imageBase64}` },
              },
            ],
          },
        ],
        // temperature 0 là bắt buộc: ở nhiệt độ mặc định model đi lạc khỏi
        // schema và đốt hết token vào khoảng trắng.
        temperature: 0,
        max_tokens: 120,
        response_format: RESPONSE_FORMAT,
      }),
    });
    if (!response.ok)
      throw new Error(
        `Bộ phân loại áo (${this.name}) trả lỗi HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`,
      );
    return this.parse(await response.json());
  }

  private parse(payload: unknown): OutfitClassification {
    const text = (payload as ChatResponse)?.choices?.[0]?.message?.content;
    if (!text) throw new Error("Bộ phân loại áo không trả về nội dung.");
    const parsed = this.extractJson(text);
    if (!parsed)
      throw new Error(
        `Bộ phân loại áo (${this.name}) trả về JSON không đọc được: ${text.slice(0, 200)}`,
      );
    const outfit = LABELS.find((label) => label === parsed.outfit);
    const confidence = Number(parsed.confidence);
    // Nhãn lạ hoặc thiếu điểm tin cậy được coi là chưa kết luận, để ảnh rơi về
    // cho người gán nhãn thay vì gán sai một cách âm thầm.
    if (!outfit) return { outfit: "UNCLASSIFIED", confidence: 0 };
    return {
      outfit,
      confidence: Number.isFinite(confidence)
        ? Math.min(1, Math.max(0, confidence))
        : 0,
    };
  }

  /**
   * Lưới an toàn cho endpoint không hỗ trợ response_format: khi đó model trả
   * JSON bọc trong khối ```json, vẫn bóc ra được.
   */
  private extractJson(
    text: string,
  ): { outfit?: unknown; confidence?: unknown } | null {
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = (fenced ? fenced[1] : text).trim();
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start === -1 || end <= start) return null;
    try {
      return JSON.parse(candidate.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

type ChatResponse = {
  choices?: Array<{ message?: { content?: string } }>;
};
