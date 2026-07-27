import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { BannerCanvasService } from "../src/modules/generations/banner-canvas.service";

const workspace = join(__dirname, "../..");

function check(condition: unknown, message: string) {
  if (!condition) throw new Error(`Unexpected result: ${message}`);
}

const storage = {
  read: (path: string) => sharp(path).toBuffer(),
} as unknown as ConstructorParameters<typeof BannerCanvasService>[0];

async function main() {
  const canvas = new BannerCanvasService(storage);
  const template = join(workspace, "template", "banner.png");
  const target = await sharp(template).metadata();
  check(target.width && target.height, "template dimensions are required");

  const generated = await sharp({
    create: {
      width: 896,
      height: 1200,
      channels: 4,
      background: { r: 200, g: 40, b: 40, alpha: 0.5 },
    },
  })
    .png()
    .toBuffer();

  const fitted = await canvas.fitToTemplate(generated, template);
  check(fitted.width === target.width && fitted.height === target.height, "canvas size");
  check(fitted.resized, "3:4 input should be resized");
  const fittedMetadata = await sharp(fitted.buffer).metadata();
  check(!fittedMetadata.hasAlpha, "output must be opaque");

  const raw = await sharp(fitted.buffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  check(
    raw.data[0] === 247 &&
      raw.data[1] === 247 &&
      raw.data[2] === 212 &&
      raw.data[3] === 255,
    "padding must use #F7F7D4",
  );

  const temporaryRoot = join(workspace, ".tmp-banner-canvas");
  await mkdir(temporaryRoot, { recursive: true });
  const alphaTemplate = join(temporaryRoot, "alpha-template.png");
  await sharp({
    create: {
      width: 567,
      height: 850,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .png()
    .toFile(alphaTemplate);
  const flattened = await canvas.fitToTemplate(generated, alphaTemplate);
  const flattenedMetadata = await sharp(flattened.buffer).metadata();
  check(!flattenedMetadata.hasAlpha, "template alpha must not create output holes");

  console.log(
    JSON.stringify({
      status: "ok",
      fitted: `${fitted.width}x${fitted.height}`,
      solidBackground: "#F7F7D4",
    }),
  );
}

void main().finally(() =>
  rm(join(workspace, ".tmp-banner-canvas"), { recursive: true, force: true }),
);
