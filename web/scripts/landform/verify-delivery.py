"""Final checks for local links, screenshot dimensions, per-run samples and delivered hashes."""
import csv
import hashlib
import json
import re
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parents[3]
docs = root / "docs/3d-city-sandbox/landform-pilot"
for page in docs.glob("*.md"):
    for target in re.findall(r"\]\(([^)]+)\)", page.read_text(encoding="utf-8-sig")):
        if not target.startswith(("https://", "http://", "#")):
            assert (page.parent / target.split("#")[0]).exists(), (page, target)

images = list((docs / "screenshots").glob("*.png"))
assert len(images) == 18
for image in images:
    with Image.open(image) as frame:
        assert frame.size == (1440, 900)
        frame.verify()

assert len(list(csv.DictReader((docs / "performance.csv").open(encoding="utf-8-sig")))) == 18
assert len(list(csv.DictReader((docs / "cameras.csv").open(encoding="utf-8-sig")))) == 9
assert json.loads((docs / "continuity.json").read_bytes())["pass"]
with (docs / "changes.csv").open(encoding="utf-8-sig") as file:
    rows = list(csv.DictReader(file))
for row in rows:
    with (root / row["path"]).open("rb") as source:
        assert hashlib.file_digest(source, "sha256").hexdigest() == row["after_sha256"], row["path"]
print(f"{len(images)} full-size images, all report links, 18 samples, 9 cameras and {len(rows)} SHA-256 entries verified.")
