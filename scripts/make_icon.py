#!/usr/bin/env python3
"""Generate KuraDocs app icon (original artwork, MIT)."""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent / "build"
ROOT.mkdir(parents=True, exist_ok=True)
SIZE = 1024


def rounded(draw, box, radius, fill):
    draw.rounded_rectangle(box, radius=radius, fill=fill)


def main() -> None:
    image = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)

    # Background: deep pine tile with a soft mint rim.
    rounded(draw, (32, 32, 992, 992), 230, (18, 31, 23, 255))
    rounded(draw, (32, 32, 992, 992), 230, (20, 35, 26, 255))
    draw.arc((48, 48, 976, 976), 200, 340, fill=(116, 160, 131, 90), width=7)

    # Back cards, offset like a small stack of documents.
    rounded(draw, (300, 262, 690, 796), 46, (44, 66, 51, 210))
    rounded(draw, (330, 230, 724, 768), 46, (50, 76, 58, 235))

    # Front document
    rounded(draw, (268, 210, 686, 768), 48, (247, 242, 231, 255))
    # Folded corner
    draw.polygon([(586, 210), (686, 310), (586, 310)], fill=(220, 210, 192, 255))
    draw.polygon([(586, 210), (686, 310), (640, 310), (586, 256)], fill=(233, 226, 212, 255))

    # Text lines
    rounded(draw, (330, 360, 540, 388), 14, (32, 51, 39, 255))
    rounded(draw, (330, 430, 600, 452), 11, (94, 108, 96, 255))
    rounded(draw, (330, 490, 560, 512), 11, (120, 133, 120, 255))
    rounded(draw, (330, 550, 522, 572), 11, (150, 160, 149, 255))

    # Coral tag bearing a small "K" cutout
    draw.ellipse((558, 566, 802, 810), fill=(223, 103, 70, 255))
    draw.ellipse((558, 566, 802, 810), outline=(255, 255, 255, 28), width=4)
    draw.line((636, 620, 636, 756), fill=(250, 246, 236, 255), width=24)
    draw.line((636, 688, 716, 622), fill=(250, 246, 236, 255), width=24)
    draw.line((636, 688, 728, 756), fill=(250, 246, 236, 255), width=24)

    # Small mint dot accent
    draw.ellipse((842, 196, 902, 256), fill=(159, 196, 173, 255))

    image.save(ROOT / "icon.png")
    image.resize((512, 512), Image.LANCZOS).save(ROOT / "icon-512.png")
    sizes = [(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)]
    image.save(ROOT / "icon.ico", sizes=sizes)
    print("Wrote build/icon.png and build/icon.ico")


if __name__ == "__main__":
    main()
