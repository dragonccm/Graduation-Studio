#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Tách nền ảnh lễ phục — cùng model isnet-general-use như PPT-tool."""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

if sys.platform == "win32":
    import io
    if hasattr(sys.stdout, "buffer"):
        sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
    if hasattr(sys.stderr, "buffer"):
        sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8", errors="replace")

from PIL import Image

Image.MAX_IMAGE_PIXELS = 600_000_000

BG_MODEL = os.environ.get("CUTOUT_MODEL", "isnet-general-use")
BG_INPUT_HEIGHT = int(os.environ.get("CUTOUT_INPUT_HEIGHT", "1024"))
_SESSION = None


def _session(model_name: str = BG_MODEL):
    global _SESSION
    if _SESSION is None or getattr(_SESSION, "model_name", None) != model_name:
        from rembg import new_session

        _SESSION = new_session(model_name)
        setattr(_SESSION, "model_name", model_name)
    return _SESSION


def _clean_alpha_artifacts(pil_img: Image.Image, threshold: int = 20, clean_area_ratio: float = 0.03) -> Image.Image:
    if pil_img.mode != "RGBA":
        return pil_img
    try:
        import cv2
        import numpy as np

        arr = np.array(pil_img)
        alpha = arr[:, :, 3]
        _, thresh = cv2.threshold(alpha, threshold, 255, cv2.THRESH_BINARY)
        num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(thresh)
        if num_labels <= 1:
            return pil_img
        areas = stats[1:, cv2.CC_STAT_AREA]
        max_idx = int(np.argmax(areas)) + 1
        max_area = stats[max_idx, cv2.CC_STAT_AREA]
        clean_mask = np.zeros_like(alpha, dtype=np.uint8)
        for label_id in range(1, num_labels):
            area = stats[label_id, cv2.CC_STAT_AREA]
            if area >= max_area * clean_area_ratio:
                clean_mask[labels == label_id] = 255
        arr[:, :, 3] = np.where(clean_mask > 0, alpha, 0)
        return Image.fromarray(arr)
    except Exception:
        return pil_img


def _trim_bottom_shadow(cut: Image.Image) -> Image.Image:
    if cut.mode != "RGBA":
        return cut
    alpha = cut.getchannel("A")
    bbox = alpha.point(lambda v: 255 if v > 8 else 0).getbbox()
    if not bbox:
        return cut
    x0, y0, x1, y1 = bbox
    w, h = x1 - x0, y1 - y0
    if h < 40:
        return cut.crop(bbox)
    trim_y = y0 + int(h * 0.92)
    region = alpha.crop((x0, trim_y, x1, y1))
    if region.getextrema()[0] < 128:
        import numpy as np

        arr = np.array(cut)
        arr[trim_y:y1, x0:x1, 3] = np.minimum(arr[trim_y:y1, x0:x1, 3], 32)
        cut = Image.fromarray(arr)
    return cut.crop(bbox)


def cutout(
    portrait: Image.Image,
    model_name: str = BG_MODEL,
    input_height: int = BG_INPUT_HEIGHT,
    threshold: int = 20,
    clean_area_ratio: float = 0.03,
    trim_shadow: bool = True,
) -> Image.Image:
    from rembg import remove

    work = portrait.convert("RGB")
    if work.height > input_height:
        scale = input_height / work.height
        work = work.resize((round(work.width * scale), input_height), Image.LANCZOS)
    out = remove(work, session=_session(model_name)).convert("RGBA")
    out = _clean_alpha_artifacts(out, threshold=threshold, clean_area_ratio=clean_area_ratio)
    if trim_shadow:
        out = _trim_bottom_shadow(out)
    bbox = out.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox()
    return out.crop(bbox) if bbox else out


def main() -> int:
    parser = argparse.ArgumentParser(description="Tách nền ảnh chân dung")
    parser.add_argument("--in", dest="input_path", required=True)
    parser.add_argument("--out", dest="output_path", required=True)
    parser.add_argument("--model", dest="model_name", default=BG_MODEL)
    parser.add_argument("--height", dest="input_height", type=int, default=BG_INPUT_HEIGHT)
    parser.add_argument("--threshold", dest="threshold", type=int, default=20)
    parser.add_argument("--clean-area", dest="clean_area", type=float, default=0.03)
    parser.add_argument("--trim-shadow", dest="trim_shadow", type=str, default="true")
    args = parser.parse_args()
    src = Path(args.input_path)
    dst = Path(args.output_path)
    if not src.is_file():
        print(f"Không tìm thấy: {src}", file=sys.stderr)
        return 1
    dst.parent.mkdir(parents=True, exist_ok=True)
    img = Image.open(src)
    trim_shadow_bool = args.trim_shadow.lower() not in ("false", "0", "no")
    result = cutout(
        img,
        model_name=args.model_name,
        input_height=args.input_height,
        threshold=args.threshold,
        clean_area_ratio=args.clean_area,
        trim_shadow=trim_shadow_bool,
    )
    result.save(dst, format="PNG", optimize=True)
    print(dst)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
