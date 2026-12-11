from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "production" / "site-assets"
if OUTPUT.exists():
    shutil.rmtree(OUTPUT)

FILES = {"index.html", "app.js", "logo.jpg", "dist/styles.css", "foundation.css",
         "storefront.css", "studios.css", "commerce.css", "public-content.css"}
for folder in ("src", "assets", "catalog"):
    extensions = {".js"} if folder == "src" else {".webp", ".png", ".jpeg", ".jpg", ".avif", ".gif", ".svg"}
    FILES.update(p.relative_to(ROOT).as_posix() for p in (ROOT / folder).rglob("*")
                 if p.is_file() and p.suffix.lower() in extensions)
for name in sorted(FILES):
    dst = OUTPUT / name
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(ROOT / name, dst)
