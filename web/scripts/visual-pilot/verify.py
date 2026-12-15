"""Run from web/. Cross-check Edge captures and summarize all nine cold sessions."""
from pathlib import Path
import csv
import json
import sys
from math import ceil
from statistics import median
from PIL import Image, ImageChops, ImageDraw, ImageStat

root = Path('../docs/3d-city-sandbox/visual-realism-pilot')
shots = root / 'screenshots'
gallery = json.loads((root / 'gallery.json').read_text())['shots']
frozen = json.loads((root / 'frozen.json').read_text())['shots']
site = json.loads((root / 'site.json').read_text(encoding='utf-8-sig'))
assert len(set(json.loads(Path('src/map/nature/pilotIds.json').read_text(encoding='utf-8-sig')))) == len(site['faces']) == 35
pilot = {b['id']+'#'+b['part'] for b in site['faces']}
assert pilot == set(json.loads(Path('src/map/nature/pilotIds.json').read_text(encoding='utf-8-sig')))
blocks = json.loads(Path('public/geo/city-sandbox/blocks.geojson').read_text(encoding='utf-8'))['features']
assert sum(f"{p['osm_type']}/{p['osm_id']}#{p['part']}" in pilot for p in (f['properties'] for f in blocks)) == 35
assert len(frozen) == 3 and len(gallery) == 12 and len({s['scene'] for s in gallery}) == 1
contact = Image.new('RGB', (960, 642), '#162235')
drawing = ImageDraw.Draw(contact)
evidence = []
for j, base in enumerate(frozen):
    view = base['view']
    def crop(mode):
        with Image.open(shots / f'{mode}-{view}.png') as im:
            assert im.size == (1440, 900)
            return im.convert('RGB').crop((310, 160, 1190, 710))
    reference = crop('M2')
    for state in (s for s in gallery if s['view'] == view):
        mode = state['mode']
        for key in ['center','zoom','pitch','bearing','clock','stats','buildings','waterGreen','terrain','relief','heads','positions','route','canvases']:
            assert state[key] == base[key], (view, mode, key)
        if mode != 'C':
            assert state['lights'] == base['lights'] and state['light'] == base['light']
        else:
            assert state['light']['anchor'] == 'map' and state['light']['position'] == [1.5,315,50]
        img = crop(mode)
        diff = ImageChops.difference(reference, img)
        assert (diff.getbbox() is None) == mode.startswith('A')
        evidence.append(dict(view=view,mode=mode,buildingFragments=state['buildings']['count'],waterGreenFragments=state['waterGreen']['count'],meanChannelDifference=ImageStat.Stat(diff).mean))
        if mode != 'A-return':
            x = 320 * 'ABC'.index(mode)
            contact.paste(img.resize((320,200),Image.Resampling.LANCZOS),(x,214*j+14))
            drawing.text((x+8,214*j),mode+' / '+view,fill='white')
contact.save(root/'comparison.jpg',quality=94)
(root/'verification.json').write_text(json.dumps(evidence,indent=2))
if '--pictures-only' in sys.argv:
    sys.exit(0)
records = list(csv.DictReader((root/'performance.csv').open()))
assert len(records) == 9 and ''.join(r['mode'] for r in records) == 'ABCBCACAB'
metrics = ['interactiveMs','readyMs','frameP50','frameP95','rendererMiB','gpuMiB']
for row in records:
    for key in metrics:
        row[key] = float(row[key])
    base = next(r for r in records if r['round']==row['round'] and r['mode']=='A')
    row['startDeltaPct'] = 100 * (row['interactiveMs']/float(base['interactiveMs'])-1)
    for key in ['renderer','gpu']:
        row[key+'DeltaMiB'] = row[key+'MiB'] - float(base[key+'MiB'])
    row['pass'] = row['startDeltaPct']<=10 and row['rendererDeltaMiB']<=128 and row['gpuDeltaMiB']<=64 and row['frameP95']<=33
def save_csv(name, rows):
    with (root/name).open('w', newline='', encoding='utf-8') as f:
        w = csv.DictWriter(f, fieldnames=rows[0].keys())
        w.writeheader()
        w.writerows(rows)
save_csv('paired.csv', records)
summary = []
for mode in 'ABC':
    samples = [r for r in records if r['mode'] == mode]
    for name, func in [('median',median),('p95',lambda v: sorted(v)[ceil(.95*len(v))-1])]:
        summary.append({'mode':mode,'statistic':name,**{k:round(func([r[k] for r in samples]),3) for k in metrics+['startDeltaPct','rendererDeltaMiB','gpuDeltaMiB']}})
save_csv('summary.csv', summary)
