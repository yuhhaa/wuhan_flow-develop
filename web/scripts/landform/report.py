"""Summarise all runs, checks and fixed cameras. Use nearest-rank quantiles."""
import csv,json,math,statistics
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
R=Path(__file__).resolve().parents[3];D=R/'docs/3d-city-sandbox/landform-pilot'
def read(file):return json.loads(file.read_bytes())
def csvrows(file):return list(csv.DictReader((D/file).open(encoding='utf-8-sig')))
def save(file,rows):
 with (D/file).open('w',newline='',encoding='utf-8-sig') as f:
  w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
def q(arr,p):return sorted(arr)[math.ceil(len(arr)*p)-1]
sites=read(R/'web/src/map/nature/landformSites.json');names={s['key']:s['name'] for s in sites}
gallery=read(D/'trial-gallery.json');old=read(D/'baseline-gallery.json')
head_checks={(r['site'],r['view']):r for r in read(D/'head-continuity.json')}
assert len(gallery['scenes'])==len(old['scenes'])==9
contact=Image.new('RGB',(1260,850),'#14202a');draw=ImageDraw.Draw(contact);font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',17)
scenes=[]
for t,b in zip(gallery['scenes'],old['scenes']):
 key=t['site'];i=t['i'];st=t['state'];s=next(s for s in sites if s['key']==key);lng,lat,zoom,pitch,bearing=s['cameras'][i]
 for record in [st,b['state']]:
  assert abs(record['center'][0]-lng)<1e-5 and abs(record['center'][1]-lat)<1e-5
  assert abs(record['zoom']-zoom)<1e-5 and abs(record['pitch']-pitch)<1e-5 and abs(record['bearing']-bearing)<1e-5
  assert record['clock']=='28800' and record['stats'][:3]==['2,000','375,865','18,154'] and record['canvases']==1
 assert st['light']['anchor']=='map' and st['light']['position']==[1.5,315,50]
 assert bool(st['terrain'])==(key=='moshan')
 hp=head_checks[key,i]
 assert hp['baseline']==b['state']['heads']==hp['candidate']==st['heads'] and hp['order_equal']
 assert hp['missing']==hp['differing_xy']==0
 if key!='moshan':
  assert st['buildings']==b['state']['buildings'] and hp['different_z']==0
  if st['positions']!=b['state']['positions']:
   # deck.gl accepts XY and XYZ with z=0 for the same flat-ground point.
   # A mismatching raw digest needs independent evidence of that difference.
   assert hp['different_dimension']>0 and hp['max_z_delta_m']==0
 scene=dict(site=key,view=i,lon=lng,lat=lat,zoom=zoom,pitch=pitch,bearing=bearing,baseline_building_fragments=b['state']['buildings']['count'],trial_building_fragments=st['buildings']['count'],visible_heads=st['heads'],loaded_crowns=t['crowns'],terrain_peak_relative=t['dem'],detail=' '.join(t['details']))
 scenes.append(scene)
 pic=Image.open(D/'screenshots'/f'trial-{key}-{i}.png');assert pic.size==(1440,900)
 x=i*420;y=next(j for j,s in enumerate(sites) if s['key']==key)*283
 contact.paste(pic.crop((390,190,1170,660)).resize((420,253),Image.Resampling.LANCZOS),(x,y+28))
 draw.text((x+9,y+2),names[key].split(' · ')[0]+'  /  '+['鸟瞰','45°','近景'][i],font=font,fill='#e1e8e9')
save('cameras.csv',scenes);contact.save(D/'three-scenes.jpg',quality=94)
pairs=[];release=[];allrows=[]
for n in range(1,4):
 runs={k:read(D/'release-pairs'/f'{k}-{n}.json') for k in ['baseline','trial']}
 base,trial=runs.values()
 startup=(trial['interactive']/base['interactive']-1)*100
 for k,run in runs.items():
  assert len(run['scenes'])==3 and not run['errors']
  release.append(dict(round=n,version=k,interactive_ms=round(run['interactive'],2),after_leave_renderer_mib=round(run['afterLeave']['memory']['renderer']/2**20,2),after_leave_gpu_mib=round(run['afterLeave']['memory']['gpu']/2**20,2),**run['afterLeave']['gl']))
 for b,t in zip(base['scenes'],trial['scenes']):
  assert b['site']==t['site'] and b['clockEnd']>28800 and t['clockEnd']>28800
  p95=q(t['intervals'],.95);dg=(t['memory']['gpu']-b['memory']['gpu'])/2**20;dr=(t['memory']['renderer']-b['memory']['renderer'])/2**20
  for k,s in [('baseline',b),('trial',t)]:
   allrows.append(dict(round=n,site=s['site'],version=k,interactive_ms=round(runs[k]['interactive'],2),frames=len(s['intervals']),frame_p50_ms=round(q(s['intervals'],.5),2),frame_p95_ms=round(q(s['intervals'],.95),2),renderer_mib=round(s['memory']['renderer']/2**20,2),gpu_mib=round(s['memory']['gpu']/2**20,2),clock_end=s['clockEnd']))
  pairs.append(dict(round=n,site=t['site'],startup_delta_pct=round(startup,2),frame_p95_ms=round(p95,2),renderer_delta_mib=round(dr,2),gpu_delta_mib=round(dg,2),passed=startup<=10 and dr<=128 and dg<=64 and p95<=33))
save('performance.csv',allrows);save('paired.csv',pairs);save('after-leave.csv',release)
summary=[]
for s in sites:
 for k in runs:
  group=[r for r in allrows if r['site']==s['key'] and r['version']==k]
  for tag,fun in [('median',statistics.median),('p95',lambda a:q(a,.95))]:
   summary.append(dict(site=s['key'],version=k,statistic=tag,**{key:round(fun([r[key] for r in group]),2) for key in ('interactive_ms','frame_p50_ms','frame_p95_ms','renderer_mib','gpu_mib')}))
save('summary.csv',summary)
print('Passed',sum(r['passed'] for r in pairs),'of',len(pairs));print(pairs)
