"""Validate references, paired cameras, checksums and deliverable sizes after the archive is sealed."""
import csv
import hashlib
import json
import re
from pathlib import Path
from zipfile import ZipFile
from PIL import Image

root = Path(__file__).resolve().parents[3]
doc = root / 'docs/3d-city-sandbox/industrial-lod2'

def read(name):
    return json.loads((doc / name).read_bytes())

def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()

def validate_photos():
    shots = read('gallery.json') + read('detail-gallery.json')
    dimensions = ['center', 'zoom', 'pitch', 'bearing', 'stats', 'clock', 'canvases']
    for old, new in zip(shots[::2], shots[1::2], strict=True):
        assert old['mode'] == 'LOD1' and new['mode'] == 'LOD2' and old['key'] == new['key']
        assert all(old[k] == new[k] for k in dimensions)
        assert not old['owners'] and len(set(new['owners'])) == 3
        assert all(n > 0 for n in old['shell']) and new['shell'] == [0, 0]
    for frozen in read('frozen-gallery.json'):
        peer = next(s for s in shots if s['key'] == frozen['key'])
        assert all(peer[k] == frozen[k] for k in dimensions)
    images = list((doc/'screenshots').glob('*.png'))
    assert len(images) == 18
    for image in images:
        with Image.open(image) as im:
            assert im.size == (1440, 900)
            im.verify()
    return len(images)

def validate_files():
    for page in doc.glob('*.md'):
        for target in re.findall(r'\]\(([^)]+)\)', page.read_text(encoding='utf8')):
            if target.startswith(('https://','http://','#')):
                continue
            assert (page.parent/target.split('#')[0]).exists(), (page.name, target)
    with (doc/'changes.csv').open(encoding='utf-8-sig') as f:
        entries = list(csv.DictReader(f))
    for item in entries:
        assert digest(root/item['path']) == item['sha256'], item['path']
    with ZipFile(doc/'dunkou-D1.zip') as archive:
        assert archive.testzip() is None
    return len(entries)

if __name__ == '__main__':
    print(f'{validate_photos()} screenshots; {validate_files()} SHA-256 entries; Markdown links and ZIP verified')
