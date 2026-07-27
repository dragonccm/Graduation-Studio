import sharp from "sharp";

/**
 * External vision providers reject very large source images before the model
 * sees them. Keep uploaded originals untouched, but send a suitably sized
 * in-memory copy to generation and visual-review providers.
 */
const MAX_REFERENCE_EDGE = 2048;
const MAX_INPUT_PIXELS = 200_000_000;

export type NormalizedReferenceImage = {
  buffer: Buffer;
  mimeType: "image/jpeg" | "image/png";
};

export async function normalizeReferenceImage(
  buffer: Buffer,
): Promise<NormalizedReferenceImage> {
  const image = sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS }).rotate();
  const metadata = await image.metadata();
  const resized = image.resize({
    width: MAX_REFERENCE_EDGE,
    height: MAX_REFERENCE_EDGE,
    fit: "inside",
    withoutEnlargement: true,
  });

  // Preserve transparency for templates while using a compact JPEG for normal
  // portrait photos. This is only a provider payload, never a stored asset.
  if (metadata.hasAlpha) {
    return {
      buffer: await resized.png({ compressionLevel: 9 }).toBuffer(),
      mimeType: "image/png",
    };
  }
  return {
    buffer: await resized.jpeg({ quality: 90, mozjpeg: true }).toBuffer(),
    mimeType: "image/jpeg",
  };
}
