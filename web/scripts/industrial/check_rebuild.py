"""Regenerate in an empty temporary directory and compare every deliverable byte."""
from pathlib import Path
from tempfile import TemporaryDirectory
import generate

original_assets = generate.ASSETS
original_doc = generate.DOC
with TemporaryDirectory(prefix='wuhan-industrial-d1-') as scratch:
    generate.ASSETS = generate.DOC = Path(scratch)
    generate.generate()
    for name in ['factories.glb', 'factories.glb.gz', 'outer-background.glb', 'parts.json']:
        original = (original_doc if name == 'parts.json' else original_assets) / name
        assert original.read_bytes() == (Path(scratch) / name).read_bytes(), name
        print(name, 'byte-identical')
