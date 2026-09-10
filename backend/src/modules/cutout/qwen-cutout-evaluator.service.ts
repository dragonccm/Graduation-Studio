import { Inject, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

export type CutoutEvaluationResult = {
  score: number; // 0 - 100
  verdict: "PASS" | "NEEDS_TUNING" | "FAIL";
  issues: string[];
  backgroundLeakage: boolean;
  edgeHalo: boolean;
  detailPreservation: {
    cap: boolean;
    tassel: boolean;
    hair: boolean;
    shoulders: boolean;
  };
  suggestedParams: {
    threshold: number;
    cleanArea: number;
    trimShadow: boolean;
    model: string;
  };
  summary: string;
};

@Injectable()
export class QwenCutoutEvaluatorService {
  private readonly logger = new Logger(QwenCutoutEvaluatorService.name);

  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  private get baseUrl() {
    return (
      this.config.get<string>("QWEN_VLM_URL") ||
      this.config.get<string>("CUTOUT_EVALUATOR_URL") ||
      "https://llm.ttpmsandbox.us.kg"
    ).replace(/\/+$/, "");
  }

  private get apiKey() {
    return (
      this.config.get<string>("QWEN_VLM_KEY") ||
      this.config.get<string>("CUTOUT_EVALUATOR_KEY") ||
      ""
    );
  }

  private get model() {
    return (
      this.config.get<string>("QWEN_VLM_MODEL") ||
      this.config.get<string>("CUTOUT_EVALUATOR_MODEL") ||
      "Qwen3.8-27B"
    );
  }

  get available() {
    return Boolean(this.baseUrl && this.model);
  }

  /**
   * Đánh giá chất lượng ảnh tách nền bằng mô hình thị giác Qwen3.8-27B.
   * Gửi đồng thời ảnh gốc/AI (trước tách) và ảnh PNG (sau tách).
   */
  async evaluate(
    originalBuffer: Buffer,
    originalMime: string,
    cutoutPngBuffer: Buffer,
  ): Promise<CutoutEvaluationResult> {
    const origB64 = `data:${originalMime};base64,${originalBuffer.toString("base64")}`;
    const cutB64 = `data:image/png;base64,${cutoutPngBuffer.toString("base64")}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 35_000);

    const systemPrompt = `Bạn là chuyên gia thẩm định và tối ưu kỹ thuật tách nền (Image Matting / Background Removal) cho ảnh chân dung tốt nghiệp cử nhân.
Nhiệm vụ: Phân tích và so sánh 2 ảnh:
- Ảnh 1: Ảnh gốc / Ảnh chân dung trước khi tách nền.
- Ảnh 2: Ảnh PNG đã tách nền (hiển thị trên nền trong suốt).

Hãy kiểm tra kỹ các tiêu chí:
1. Độ sạch nền (Background leakage): Có bị sót mảng nền cũ ở kẽ nách, kẽ tay, nếp áo, hoặc dính viền trắng/xám (edge halo) quanh tóc và mũ không?
2. Mép mũ cử nhân & Tua rua (Mortarboard & Tassel): Mép mũ có bị lẹm góc/mất khối không? Sợi tua rua mũ có bị cắt đứt đoạn không?
3. Sợi tóc & Cổ áo: Tóc mai, tóc dài và viền cổ áo có được giữ tự nhiên không?
4. Đáy ảnh (Bottom shadow): Có bị dính bóng đen dưới mép áo không?

BẮT BUỘC trả về kết quả dưới định dạng JSON duy nhất theo schema sau (không markdown, không bọc khối, chỉ JSON thô):
{
  "score": <số nguyên 0-100>,
  "verdict": "<PASS nếu score >= 85 | NEEDS_TUNING nếu 60-84 | FAIL nếu < 60>",
  "issues": ["<chuỗi mô tả ngắn gọn từng lỗi phát hiện được, ví dụ: 'Viền mũ bị lẹm góc trái', 'Dính viền xám ở vai phải'>"],
  "backgroundLeakage": <true | false>,
  "edgeHalo": <true | false>,
  "detailPreservation": {
    "cap": <true | false>,
    "tassel": <true | false>,
    "hair": <true | false>,
    "shoulders": <true | false>
  },
  "suggestedParams": {
    "threshold": <số nguyên từ 10 đến 40, mặc định 20>,
    "cleanArea": <số thực từ 0.01 đến 0.08, mặc định 0.03>,
    "trimShadow": <true | false, mặc định true>,
    "model": "<isnet-general-use | bria-rmbg | u2net>"
  },
  "summary": "<Nhận xét tổng quan 1-2 câu tiếng Việt>"
}`;

    try {
      const response = await fetch(`${this.baseUrl}/v1/chat/completions`, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "content-type": "application/json",
          ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: this.model,
          messages: [
            { role: "system", content: systemPrompt },
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: "Hãy đánh giá chất lượng ảnh tách nền này so với ảnh gốc. So sánh kỹ mép mũ cử nhân, tua rua, tóc và viền áo:",
                },
                {
                  type: "image_url",
                  image_url: { url: origB64 },
                },
                {
                  type: "image_url",
                  image_url: { url: cutB64 },
                },
              ],
            },
          ],
          max_tokens: 1024,
          temperature: 0.1,
          chat_template_kwargs: { enable_thinking: false },
        }),
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Qwen3.8-27B HTTP ${response.status}: ${errText.slice(0, 200)}`);
      }

      const data = await response.json();
      const rawText = data?.choices?.[0]?.message?.content?.trim() || "{}";
      const cleanJson = rawText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();

      const parsed = JSON.parse(cleanJson);
      return {
        score: typeof parsed.score === "number" ? parsed.score : 80,
        verdict: parsed.verdict || (parsed.score >= 85 ? "PASS" : "NEEDS_TUNING"),
        issues: Array.isArray(parsed.issues) ? parsed.issues : [],
        backgroundLeakage: Boolean(parsed.backgroundLeakage),
        edgeHalo: Boolean(parsed.edgeHalo),
        detailPreservation: {
          cap: parsed.detailPreservation?.cap ?? true,
          tassel: parsed.detailPreservation?.tassel ?? true,
          hair: parsed.detailPreservation?.hair ?? true,
          shoulders: parsed.detailPreservation?.shoulders ?? true,
        },
        suggestedParams: {
          threshold: Number(parsed.suggestedParams?.threshold) || 20,
          cleanArea: Number(parsed.suggestedParams?.cleanArea) || 0.03,
          trimShadow: parsed.suggestedParams?.trimShadow !== false,
          model: parsed.suggestedParams?.model || "isnet-general-use",
        },
        summary: parsed.summary || "Đã phân tích chất lượng ảnh tách nền.",
      };
    } catch (error) {
      this.logger.warn(`Qwen3.8-27B evaluation failed: ${error instanceof Error ? error.message : String(error)}`);
      return {
        score: 75,
        verdict: "NEEDS_TUNING",
        issues: ["Không thể kết nối Qwen3.8-27B VLM, áp dụng thông số mặc định."],
        backgroundLeakage: false,
        edgeHalo: false,
        detailPreservation: { cap: true, tassel: true, hair: true, shoulders: true },
        suggestedParams: { threshold: 20, cleanArea: 0.03, trimShadow: true, model: "isnet-general-use" },
        summary: "Đánh giá tự động cục bộ: Khuyến nghị kiểm tra kỹ viền tóc và tua rua mũ.",
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}
