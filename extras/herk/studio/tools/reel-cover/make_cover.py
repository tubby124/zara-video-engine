# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=10"]
# ///
"""Make a Zara-ready Reel cover: 1080x1920 sRGB JPEG, 2 MiB max, no metadata.

Zara sends it as the Instagram Reel cover (cover_url) and the Facebook Reel cover.
Instagram can't change a cover after posting, so check proof.jpg before approving.

  uv run studio/tools/reel-cover/make_cover.py --video final.mp4 --at 2.4 \
      --title "CALGARY WORDS|No. 03 DEERFOOT" --out deliver/cover.jpg

--at       hero frame in seconds (or --image for a ready picture; it is centre-cropped to 9:16)
--title    optional; "|" splits lines. Skip it when the frame already carries the title.
Writes the cover and <name>-proof.jpg (the cover + the 3:4, 4:5 and 1:1 crops the grid and feed use).
"""
from __future__ import annotations

import argparse
import io
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

W, H = 1080, 1920
MAX_BYTES = 2 * 1024 * 1024  # Zara's cap (Meta allows 8 MB)
FONT = "/System/Library/Fonts/Avenir Next.ttc"
HEAVY = 8
# The 1:1 centre square (feed) is the tightest crop: y 420-1500. Keep the title inside it with a margin.
SAFE_TOP, SAFE_BOTTOM, SIDE = 480, 1440, 90


def frame(video: Path, at: float) -> Image.Image:
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "f.png"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{at:.3f}", "-i", str(video), "-frames:v", "1", str(out)],
                       check=True)
        return Image.open(out).convert("RGB")


def fill_9x16(img: Image.Image) -> Image.Image:
    scale = max(W / img.width, H / img.height)
    img = img.resize((round(img.width * scale), round(img.height * scale)), Image.LANCZOS)
    left, top = (img.width - W) // 2, (img.height - H) // 2
    return img.crop((left, top, left + W, top + H))


def draw_title(img: Image.Image, title: str) -> Image.Image:
    lines = [line.strip() for line in title.split("|") if line.strip()]
    size = 132
    while size > 48:
        font = ImageFont.truetype(FONT, size, index=HEAVY)
        widths = [font.getlength(line) for line in lines]
        height = len(lines) * size * 1.12
        if max(widths) <= W - 2 * SIDE and height <= SAFE_BOTTOM - SAFE_TOP:
            break
        size -= 4
    else:
        sys.exit("Title is too long for the safe area. Shorten it or use fewer lines.")
    # Soft dark band behind the text so it reads on any frame.
    shade = Image.new("L", (W, H), 0)
    top = (SAFE_TOP + SAFE_BOTTOM) / 2 - height / 2
    ImageDraw.Draw(shade).rectangle((0, top - 60, W, top + height + 60), fill=120)
    img = Image.composite(Image.new("RGB", (W, H), (0, 0, 0)), img, shade)
    draw = ImageDraw.Draw(img)
    for i, line in enumerate(lines):
        y = top + i * size * 1.12
        draw.text((W / 2, y), line, font=font, fill=(245, 242, 235), anchor="ma",
                  stroke_width=max(2, size // 30), stroke_fill=(0, 0, 0))
    return img


def jpeg(img: Image.Image) -> bytes:
    for quality in range(92, 59, -4):
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=quality, optimize=True, progressive=True)  # Pillow writes no EXIF by default
        if buf.tell() <= MAX_BYTES:
            return buf.getvalue()
    sys.exit("Could not get the cover under 2 MiB.")


def proof(img: Image.Image) -> Image.Image:
    def centre(ratio_w: int, ratio_h: int) -> Image.Image:
        h = W * ratio_h // ratio_w
        return img.crop((0, (H - h) // 2, W, (H + h) // 2))
    tiles = [("Reel 9:16", img), ("Grid 3:4", centre(3, 4)), ("Grid 4:5", centre(4, 5)), ("Feed 1:1", centre(1, 1))]
    th = 640
    label = ImageFont.truetype(FONT, 30, index=2)
    sheet = Image.new("RGB", (sum(round(t.width * th / t.height) for _, t in tiles) + 20 * 5, th + 80), (30, 30, 30))
    x = 20
    draw = ImageDraw.Draw(sheet)
    for name, tile in tiles:
        small = tile.resize((round(tile.width * th / tile.height), th), Image.LANCZOS)
        sheet.paste(small, (x, 60))
        draw.text((x, 15), name, font=label, fill=(230, 230, 230))
        x += small.width + 20
    return sheet


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--video", type=Path)
    src.add_argument("--image", type=Path)
    ap.add_argument("--at", type=float, default=0.0, help="hero frame time in seconds (with --video)")
    ap.add_argument("--title", default="", help='optional title; "|" splits lines')
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()
    if args.out.suffix.lower() not in (".jpg", ".jpeg"):
        sys.exit("--out must end in .jpg")
    img = frame(args.video, args.at) if args.video else Image.open(args.image).convert("RGB")
    img = fill_9x16(img)
    if args.title:
        img = draw_title(img, args.title)
    data = jpeg(img)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_bytes(data)
    proof_path = args.out.with_name(args.out.stem + "-proof.jpg")
    proof(img).save(proof_path, "JPEG", quality=85)
    print(f"cover: {args.out} ({W}x{H}, {len(data) / 1024:.0f} KiB, limit 2048 KiB)")
    print(f"proof: {proof_path}  <- open it: title must sit inside every crop")


if __name__ == "__main__":
    main()
