"""Compose Open Graph cards and resize approved catalog artwork with Pillow."""
import json
from pathlib import Path
import sys

from PIL import Image, ImageOps

output = Path(sys.argv[1])
manifest = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8"))
og = output / "assets" / "og"
responsive = output / "assets" / "responsive"
og.mkdir(parents=True, exist_ok=True)
responsive.mkdir(parents=True, exist_ok=True)


def paste(canvas, path, area):
    image = ImageOps.contain(Image.open(path).convert("RGBA"), area[2:], Image.Resampling.LANCZOS)
    position = (area[0] + (area[2] - image.width) // 2, area[1] + (area[3] - image.height) // 2)
    canvas.paste(image, position, image)


def social_image(images, target):
    if target.is_file() and all(target.stat().st_mtime >= Path(path).stat().st_mtime for path in images + [Path("logo.jpg")]):
        return
    canvas = Image.new("RGB", (1200, 630), "#fafafa")
    canvas.paste("#FF5000", (0, 0, 1200, 18))
    paste(canvas, "logo.jpg", (65, 80, 310, 470))
    if len(images) == 1:
        paste(canvas, images[0], (410, 65, 700, 500))
    else:
        for index, image in enumerate(images):
            paste(canvas, image, (415 + index * 228, 135, 216, 355))
    canvas.save(target, quality=88, optimize=True, progressive=True)


social_image([Path("assets/editorial") / (sku + ".webp") for sku in ("ANM-15", "TEC-03", "BOK-01")],
             og / "og-default.jpg")
for item in manifest:
    sku, source = item["sku"], Path(item["image"] or ".")
    if not source.is_file():
        continue
    social_image([source], og / (sku + ".jpg"))
    if source.as_posix() == "catalog/" + sku + ".png":
        with Image.open(source) as image:
            for width in (240, 480):
                target = responsive / (sku + "-" + str(width) + ".webp")
                if target.is_file() and target.stat().st_mtime >= source.stat().st_mtime:
                    continue
                image.copy().resize(
                    (width, max(1, round(width * image.height / image.width))), Image.Resampling.LANCZOS
                ).save(target, quality=82, method=4)
with Image.open("logo.jpg") as image:
    ImageOps.contain(image, (96, 96)).save(responsive / "logo-96.webp", quality=85)
for sku in ("ANM-15", "TEC-03", "MEM-29"):
    with Image.open(Path("assets/editorial") / (sku + ".webp")) as image:
        for width in (160, 320):
            scaled = image.resize((width, round(width * image.height / image.width)), Image.Resampling.LANCZOS)
            scaled.save(responsive / ("hero-" + sku + "-" + str(width) + ".webp"), quality=84)
for sku in ("BOK-01", "TEC-03", "MEM-02", "STD-19", "ANM-15", "SPT-03", "SPT-05", "LOG-01"):
    with Image.open(Path("assets/editorial") / (sku + ".webp")) as image:
        ImageOps.contain(image, (240, 180)).save(responsive / ("collection-" + sku + ".webp"), quality=83)
