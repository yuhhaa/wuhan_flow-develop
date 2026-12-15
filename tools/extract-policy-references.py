from pathlib import Path
from zipfile import ZipFile
from lxml import etree
from pypdf import PdfReader
import json

root = Path('D:/school/车流')
out = Path('tmp/policy-reference')
out.mkdir(parents=True, exist_ok=True)
names = ['申报书V2.pdf', '相关政策及思考.docx', '最终版(3).docx', '最终稿-信管2202-李元勋(1).docx', '最终版(2).docx']
inventory = []
for name in names:
    path = root / name
    target = out / path.stem
    target.mkdir(exist_ok=True)
    if path.suffix == '.docx':
        with ZipFile(path) as z:
            tree = etree.fromstring(z.read('word/document.xml'))
            ns = {'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
            paragraphs = [''.join(p.itertext()) for p in []]
            paragraphs = [''.join(p.xpath('.//w:t/text()', namespaces=ns)) for p in tree.xpath('//w:p', namespaces=ns)]
            text = '\n'.join(paragraphs)
            media = [f for f in z.namelist() if f.startswith('word/media/')]
            for f in media:
                (target / Path(f).name).write_bytes(z.read(f))
            links = []
            if 'word/_rels/document.xml.rels' in z.namelist():
                rels = etree.fromstring(z.read('word/_rels/document.xml.rels'))
                links = [r.get('Target') for r in rels if r.get('TargetMode') == 'External']
            (target / 'links.json').write_text(json.dumps(links, ensure_ascii=False, indent=2), encoding='utf8')
        inventory.append({'file': name, 'images': len(media), 'characters': len(text)})
    else:
        reader = PdfReader(path)
        text = '\n'.join(f'\n--- PAGE {i+1} ---\n' + (p.extract_text() or '') for i, p in enumerate(reader.pages))
        inventory.append({'file': name, 'pages': len(reader.pages), 'characters': len(text)})
    (target / 'text.txt').write_text(text, encoding='utf8')
print(json.dumps(inventory, ensure_ascii=False, indent=2))
