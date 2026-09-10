import os
import sys
import io
from PIL import Image, ImageOps, ImageFilter
from rembg import remove

def composite_student(student_source_path, gown_template_path, output_jpg_path, output_png_path, is_female=True):
    print(f"Processing {student_source_path} onto {gown_template_path}...")
    # Load gown template
    gown_img = Image.open(gown_template_path).convert("RGBA")
    gown_w, gown_h = gown_img.size

    # Load student image and remove background
    student_raw = Image.open(student_source_path).convert("RGB")
    student_cutout = remove(student_raw)

    # Crop to bounding box of content
    bbox = student_cutout.getbbox()
    if bbox:
        student_cutout = student_cutout.crop(bbox)

    s_w, s_h = student_cutout.size

    # Scale student head to fit template
    target_h = int(gown_h * 0.45)
    ratio = target_h / float(s_h)
    target_w = int(s_w * ratio)

    student_resized = student_cutout.resize((target_w, target_h), Image.Resampling.LANCZOS)

    # Create background canvas (warm studio light grey/cream)
    bg = Image.new("RGBA", (gown_w, gown_h), (240, 240, 242, 255))

    # Paste student head
    head_x = (gown_w - target_w) // 2
    head_y = int(gown_h * 0.08)

    bg.paste(student_resized, (head_x, head_y), student_resized)

    # Overlay gown
    bg.paste(gown_img, (0, 0), gown_img)

    # Save final JPG
    final_rgb = bg.convert("RGB")
    os.makedirs(os.path.dirname(output_jpg_path), exist_ok=True)
    final_rgb.save(output_jpg_path, "JPEG", quality=95)
    print(f"Saved JPG: {output_jpg_path}")

    # Generate transparent cutout PNG
    os.makedirs(os.path.dirname(output_png_path), exist_ok=True)
    final_cutout = remove(final_rgb)
    final_cutout.save(output_png_path, "PNG")
    print(f"Saved PNG cutout: {output_png_path}")

if __name__ == "__main__":
    female_gown = "uploads/cmsx2lrrh01imk54k3g8inqbo/outfits/outfit_graduation/220010-cmsx2o2o205shk54kaectdbpl.jpg"
    male_gown = "uploads/cmsx2lrrh01imk54k3g8inqbo/outfits/outfit_graduation/220994-cmsx2o2ig05rak54k32tnziq6.jpg"

    # 1. Nguyễn Thị Huỳnh Như (224827)
    composite_student(
        "uploads/cmsx2lrrh01imk54k3g8inqbo/sources/unclassified/224827.png",
        female_gown,
        "uploads/cmsx2lrrh01imk54k3g8inqbo/outfits/outfit_graduation/224827-cmsx2o2ig05qyk54kpozycsrw.jpg",
        "uploads/cmsx2lrrh01imk54k3g8inqbo/cutouts/224827-cmsx2o2ig05qyk54kpozycsrw.png",
        is_female=True
    )

    # 2. Nguyễn Thảo Vy (220689)
    composite_student(
        "uploads/cmsx2lrrh01imk54k3g8inqbo/sources/unclassified/220689.png",
        female_gown,
        "uploads/cmsx2lrrh01imk54k3g8inqbo/outfits/outfit_graduation/220689-cmsx2o2ns05sek54kzt2tujrx.jpg",
        "uploads/cmsx2lrrh01imk54k3g8inqbo/cutouts/220689-cmsx2o2ns05sek54kzt2tujrx.png",
        is_female=True
    )

    # 3. Lam Phú Hải (223336)
    composite_student(
        "uploads/cmsx2lrrh01imk54k3g8inqbo/sources/unclassified/223336.jpg",
        male_gown,
        "uploads/cmsx2lrrh01imk54k3g8inqbo/outfits/outfit_graduation/223336-cmsx2o2ns05sfk54kte2diggz.jpg",
        "uploads/cmsx2lrrh01imk54k3g8inqbo/cutouts/223336-cmsx2o2ns05sfk54kte2diggz.png",
        is_female=False
    )
