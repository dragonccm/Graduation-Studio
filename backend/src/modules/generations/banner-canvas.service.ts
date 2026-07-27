import { Inject, Injectable } from "@nestjs/common";
import sharp from "sharp";
import { StorageService } from "../../common/storage/storage.service";

export type CanvasResult = {
  buffer: Buffer;
  width: number;
  height: number;
  /** Banner contain có đệm alpha luôn được xuất PNG. */
  format?: "png";
  /** false khi ảnh ra đã đúng khung, hoặc khi không đọc được kích thước mẫu. */
  resized: boolean;
};

@Injectable()
export class BannerCanvasService {
  constructor(@Inject(StorageService) private readonly storage: StorageService) {}

  private readonly background = { r: 247, g: 247, b: 212, alpha: 1 };

  /**
   * Đưa banner về đúng khung của ảnh mẫu thành phẩm.
   *
   * Cần thiết vì provider không xuất được khung của trường: banner mẫu là
   * 1024x1535 (2:3) nhưng Google chỉ nhận hai tỷ lệ dọc — 3:4 (ra 896x1200) và
   * PORTRAIT (ra 768x1376); mọi enum khác bị từ chối. Tỷ lệ 2:3 nằm kẹt giữa
   * hai giá trị đó nên không xin thẳng được.
   *
   * Dùng `contain` để giữ trọn hai nhân vật. Phần chênh lệch tỷ lệ được đệm alpha
   * trong suốt; tuyệt đối không dùng alpha contour của template làm mask vì model
   * không đặt người khớp từng pixel và mask cố định sẽ cắt xuyên mặt/tay/thân.
   */
  async fitToTemplate(
    buffer: Buffer,
    templatePath: string,
  ): Promise<CanvasResult> {
    const template = await this.storage.read(templatePath);
    const target = await sharp(template).metadata();
    const current = await sharp(buffer).metadata();
    if (!target.width || !target.height)
      return {
        buffer,
        width: current.width ?? 0,
        height: current.height ?? 0,
        resized: false,
      };
    const sizeChanged =
      current.width !== target.width || current.height !== target.height;
    const image = sharp(buffer).flatten({ background: this.background });
    const fitted = await (sizeChanged
      ? image.resize(target.width, target.height, {
          fit: "contain",
          position: "centre",
          background: this.background,
        })
      : image)
      .png()
      .toBuffer();
    return {
      buffer: fitted,
      width: target.width,
      height: target.height,
      resized: sizeChanged,
      format: "png",
    };
  }
}
