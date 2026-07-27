import { Injectable } from "@nestjs/common";
import sharp from "sharp";

export type AutoCheckResult = {
  valid: boolean;
  width: number;
  height: number;
  format: string;
  issues: string[];
};

@Injectable()
export class AutoCheckService {
  /**
   * Banner được fit về khung mẫu sau khi kiểm tra. Provider tạo ảnh không phải
   * lúc nào cũng hỗ trợ đúng tỷ lệ (đặc biệt Antigravity), nên tỷ lệ thô là
   * gợi ý cho prompt chứ không phải lý do loại một ảnh hợp lệ.
   */
  async inspect(
    buffer: Buffer,
    aspectRatio: string | null,
  ): Promise<AutoCheckResult> {
    const metadata = await sharp(buffer).metadata();
    const width = metadata.width ?? 0;
    const height = metadata.height ?? 0;
    const format = metadata.format ?? "unknown";
    const issues = [
      (!width || !height) && "Không đọc được kích thước ảnh",
      Math.min(width, height) < 512 && "Độ phân giải dưới 512px",
    ].filter(Boolean) as string[];
    return { valid: issues.length === 0, width, height, format, issues };
  }
}
