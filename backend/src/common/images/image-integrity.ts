import sharp from "sharp";

/**
 * Kiểm tra ảnh có thật sự dùng được không.
 *
 * Chỉ đọc metadata là chưa đủ: file HEIC bị cắt cụt vẫn khai báo đúng kích thước
 * ở phần đầu nhưng giải mã tới giữa chừng thì gãy. Nếu tin metadata rồi đem ảnh
 * đó đi giao nộp, người duyệt sẽ nhận một ô ảnh vỡ mà không rõ vì sao.
 *
 * Nên bắt buộc giải mã thật, thu nhỏ về vài pixel để không tốn công vô ích.
 */
export type ImageIntegrity =
  | { ok: true; width: number; height: number }
  | { ok: false; reason: string };

export async function checkImageIntegrity(
  buffer: Buffer,
): Promise<ImageIntegrity> {
  const metadata = await sharp(buffer)
    .metadata()
    .catch(() => null);
  if (!metadata?.width || !metadata?.height)
    return { ok: false, reason: "Không đọc được kích thước ảnh." };
  try {
    await sharp(buffer).resize(8, 8, { fit: "inside" }).raw().toBuffer();
  } catch (error) {
    const detail = error instanceof Error ? error.message.split("\n")[0] : "";
    return {
      ok: false,
      reason: `Ảnh hỏng, không giải mã được${detail ? ` (${detail})` : ""}.`,
    };
  }
  return { ok: true, width: metadata.width, height: metadata.height };
}
