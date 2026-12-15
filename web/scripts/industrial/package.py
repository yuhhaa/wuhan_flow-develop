"""Write an asset-only delivery ZIP with stable entry order and timestamps."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

root = Path(__file__).resolve().parents[3]
docs = root / 'docs/3d-city-sandbox/industrial-lod2'
assets = root / 'tmp/industrial-d1-assets'
inputs = [
    assets / 'factories.glb', assets / 'factories.glb.gz', assets / 'outer-background.glb',
    docs / 'parts.json', docs / 'geometry.json', docs / 'model.md', docs / 'reproduce.md',
    Path(__file__).with_name('generate.py'), Path(__file__).with_name('verify_geometry.py'),
]
with ZipFile(docs / 'dunkou-D1.zip', 'w') as bundle:
    for file in inputs:
        entry = ZipInfo(file.name, (2026, 12, 10, 0, 0, 0))
        entry.compress_type = ZIP_DEFLATED
        bundle.writestr(entry, file.read_bytes())
