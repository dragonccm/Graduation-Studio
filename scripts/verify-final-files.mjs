import sharp from "sharp";
import { resolve } from "node:path";
import { existsSync, statSync } from "node:fs";

async function checkFile(relPath) {
  const full = resolve("uploads", relPath);
  const exists = existsSync(full);
  if (!exists) {
    console.log(`❌ File NOT found: ${relPath}`);
    return;
  }
  const stat = statSync(full);
  const meta = await sharp(full).metadata();
  console.log(`✅ File OK: ${relPath} | Size: ${Math.round(stat.size / 1024)} KB | Dim: ${meta.width}x${meta.height} | Format: ${meta.format}`);
}

async function main() {
  console.log("=== 1. Nguyễn Thị Huỳnh Như (224827) ===");
  await checkFile("cmsx2lrrh01imk54k3g8inqbo/outfits/outfit_graduation/224827-cmsx2o2ig05qyk54kpozycsrw.jpg");
  await checkFile("cmsx2lrrh01imk54k3g8inqbo/cutouts/224827-cmsx2o2ig05qyk54kpozycsrw.png");

  console.log("\n=== 2. Nguyễn Thảo Vy (220689) ===");
  await checkFile("cmsx2lrrh01imk54k3g8inqbo/outfits/outfit_graduation/220689-cmsx2o2ns05sek54kzt2tujrx.jpg");
  await checkFile("cmsx2lrrh01imk54k3g8inqbo/cutouts/220689-cmsx2o2ns05sek54kzt2tujrx.png");
}

main().catch(console.error);
