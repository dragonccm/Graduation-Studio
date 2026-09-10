import { Inject, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

type ChatResponse = {
  choices?: { message?: { content?: string } }[];
};

/**
 * Dùng một LLM văn bản (mặc định là chính endpoint Gemma đang phân loại áo) để
 * HÒA GIẢI ghi chú sửa của người duyệt với prompt gốc trước khi tạo lại ảnh.
 *
 * Vì sao cần: ghi chú mới người duyệt gửi kèm có thể MÂU THUẪN với prompt cũ
 * (ví dụ prompt cũ ép "nền xám tối dần ra viền" còn ghi chú mới đòi "nền sáng").
 * Nối chuỗi thô khiến model nhận hai chỉ dẫn ngược nhau. Gemma sẽ viết lại thành
 * một prompt thống nhất, ưu tiên ghi chú mới ở phần xung đột và giữ nguyên các
 * ràng buộc còn lại (danh tính khuôn mặt, bố cục, giải phẫu tay...).
 *
 * Không cấu hình hoặc lỗi mạng thì tự lùi về cách nối chuỗi cũ — không bao giờ
 * chặn thao tác duyệt.
 */
@Injectable()
export class PromptRefinerService {
  private readonly logger = new Logger(PromptRefinerService.name);

  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  private get baseUrl() {
    return (
      this.config.get<string>("PROMPT_REFINER_URL", "") ||
      this.config.get<string>("OUTFIT_CLASSIFIER_URL", "")
    ).replace(/\/+$/, "");
  }

  private get model() {
    return (
      this.config.get<string>("PROMPT_REFINER_MODEL", "") ||
      this.config.get<string>("OUTFIT_CLASSIFIER_MODEL", "")
    );
  }

  private get key() {
    return (
      this.config.get<string>("PROMPT_REFINER_KEY", "") ||
      this.config.get<string>("OUTFIT_CLASSIFIER_KEY", "")
    );
  }

  get available() {
    return Boolean(this.baseUrl && this.model);
  }

  /**
   * Trả về prompt đã hòa giải. `fallback` được gọi khi refiner chưa cấu hình,
   * lỗi HTTP, hết giờ, hoặc trả về rỗng — luồng tạo lại luôn có prompt để chạy.
   */
  async refineOrFallback(
    basePrompt: string,
    note: string,
    fallback: () => string,
  ): Promise<string> {
    const trimmedNote = note.trim();
    if (!trimmedNote) return fallback();
    if (!this.available) return fallback();
    try {
      const refined = await this.refine(basePrompt, trimmedNote);
      return refined || fallback();
    } catch (error) {
      this.logger.warn(
        `Gemma tinh chỉnh prompt thất bại, dùng prompt gộp thô: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return fallback();
    }
  }

  private async refine(basePrompt: string, note: string): Promise<string> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25_000);
    try {
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "content-type": "application/json",
          ...(this.key ? { authorization: `Bearer ${this.key}` } : {}),
        },
        body: JSON.stringify({
          model: this.model,
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            {
              role: "user",
              content: buildUserMessage(basePrompt, note),
            },
          ],
          temperature: 0.2,
          max_tokens: 2048,
        }),
      });
      if (!response.ok)
        throw new Error(
          `HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`,
        );
      const payload = (await response.json()) as ChatResponse;
      const text = payload?.choices?.[0]?.message?.content?.trim();
      return stripFences(text ?? "");
    } finally {
      clearTimeout(timeout);
    }
  }
}

const SYSTEM_PROMPT = `Bạn là biên tập viên prompt cho một mô hình tạo ảnh chân dung lễ phục tốt nghiệp. Nhiệm vụ: hợp nhất PROMPT GỐC với GHI CHÚ SỬA của người duyệt thành MỘT prompt hoàn chỉnh, mạch lạc, không mâu thuẫn.

Quy tắc:
- Khi ghi chú sửa mâu thuẫn với prompt gốc, ƯU TIÊN ghi chú sửa; điều chỉnh hoặc bỏ câu cũ bị chỏi thay vì để cả hai.
- Giữ nguyên mọi ràng buộc không bị ghi chú đụng tới: giữ 100% khuôn mặt/nhận dạng sinh viên, bố cục bán thân chuẩn (đầu đến ngang hông), tư thế khoanh tay, quy tắc giải phẫu tay, mô tả trang phục, chỉ trả về một ảnh.
- Không thêm yêu cầu mới ngoài hai nguồn trên. Không bịa chi tiết.
- Viết bằng tiếng Việt, cùng văn phong chỉ dẫn như prompt gốc.
- CHỈ trả về nội dung prompt cuối cùng, không lời dẫn, không giải thích, không dấu \`\`\`.`;

function buildUserMessage(basePrompt: string, note: string) {
  return `PROMPT GỐC:
"""
${basePrompt}
"""

GHI CHÚ SỬA CỦA NGƯỜI DUYỆT (ưu tiên khi xung đột):
"""
${note}
"""

Trả về prompt đã hợp nhất:`;
}

/** Lỡ model bọc kết quả trong khối ``` thì bóc ra. */
function stripFences(text: string) {
  const fenced = text.match(/```(?:\w+)?\s*([\s\S]*?)```/);
  return (fenced ? fenced[1] : text).trim();
}
