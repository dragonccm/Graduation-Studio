import sharp from "sharp";
import { resolve } from "node:path";

async function main() {
  const fRef = resolve("uploads/cmsx2lrrh01imk54k3g8inqbo/outfits/outfit_graduation/220010-cmsx2o2o205shk54kaectdbpl.jpg");
  const mRef = resolve("uploads/cmsx2lrrh01imk54k3g8inqbo/outfits/outfit_graduation/220994-cmsx2o2ig05rak54k32tnziq6.jpg");
  const s1 = resolve("uploads/cmsx2lrrh01imk54k3g8inqbo/source-cutouts/224827-cmsx2nfb604tvk54kibka0e83.png");
  const s2 = resolve("uploads/cmsx2lrrh01imk54k3g8inqbo/source-cutouts/220689-cmsx2mofq03qrk54kxoj4tl9y.png");
  const s3 = resolve("uploads/cmsx2lrrh01imk54k3g8inqbo/source-cutouts/223336-cmsx2n56404fzk54kjkv7r1e6.png");

  console.log("Female Ref:", await sharp(fRef).metadata());
  console.log("Male Ref:", await sharp(mRef).metadata());
  console.log("Student 224827:", await sharp(s1).metadata());
  console.log("Student 220689:", await sharp(s2).metadata());
  console.log("Student 223336:", await sharp(s3).metadata());
}

main().catch(console.error);
