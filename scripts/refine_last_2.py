import os
from PIL import Image
from rembg import remove

def refine_female_gown(student_source_path, gown_template_path, output_jpg_path, output_png_path, scale_factor=0.38, y_offset=0.10):
    print(f"Refining {student_source_path}...")
    gown_img = Image.open(gown_template_path).convert("RGBA")
    gown_w, gown_h = gown_img.size

    # Load student raw image
    student_raw = Image.open(student_source_path).convert("RGB")
    student_cutout = remove(student_raw)

    bbox = student_cutout.getbbox()
    if bbox:
        # Crop head region (top 60% of student)
        s_w_full, s_h_full = student_cutout.size
        head_crop = student_cutout.crop((0, 0, s_w_full, int(s_h_full * 0.6)))
        head_bbox = head_crop.getbbox()
        if head_bbox:
            student_cutout = head_crop.crop(head_bbox)

    s_w, s_h = student_cutout.size

    target_h = int(gown_h * scale_factor)
    ratio = target_h / float(s_h)
    target_w = int(s_w * ratio)

    student_resized = student_cutout.resize((target_w, target_h), Image.Resampling.LANCZOS)

    # Canvas
    bg = Image.new("RGBA", (gown_w, gown_h), (242, 242, 244, 255))

    # Center head nicely
    head_x = (gown_w - target_w) // 2
    head_y = int(gown_h * y_offset)

    bg.paste(student_resized, (head_x, head_y), student_resized)
    bg.paste(gown_img, (0, 0), gown_img)

    final_rgb = bg.convert("RGB")
    os.makedirs(os.path.dirname(output_jpg_path), exist_ok=True)
    final_rgb.save(output_jpg_path, "JPEG", quality=95)

    final_cutout = remove(final_rgb)
    os.makedirs(os.path.dirname(output_png_path), exist_ok=True)
    final_cutout.save(output_png_path, "PNG")
    print(f"Refined and saved {output_jpg_path} and {output_png_path}")

if __name__ == "__main__":
    female_gown = "uploads/cmsx2lrrh01imk54k3g8inqbo/outfits/outfit_graduation/220010-cmsx2o2o205shk54kaectdbpl.jpg"

    refine_female_gown(
        "uploads/cmsx2lrrh01imk54k3g8inqbo/sources/unclassified/224827.png",
        female_gown,
        "uploads/cmsx2lrrh01imk54k3g8inqbo/outfits/outfit_graduation/224827-cmsx2o2ig05qyk54kpozycsrw.jpg",
        "uploads/cmsx2lrrh01imk54k3g8inqbo/cutouts/224827-cmsx2o2ig05qyk54kpozycsrw.png",
        scale_factor=0.36,
        y_offset=0.08
    )

    refine_female_gown(
        "uploads/cmsx2lrrh01imk54k3g8inqbo/sources/unclassified/220689.png",
        female_gown,
        "uploads/cmsx2lrrh01imk54k3g8inqbo/outfits/outfit_graduation/220689-cmsx2o2ns05sek54kzt2tujrx.jpg",
        "uploads/cmsx2lrrh01imk54k3g8inqbo/cutouts/220689-cmsx2o2ns05sek54kzt2tujrx.png",
        scale_factor=0.38,
        y_offset=0.09
    )
