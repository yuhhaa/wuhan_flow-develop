"""One local research engine. No HTTP listener, no writes to archived candidates."""
from pathlib import Path
import sys,json,math
from contextlib import redirect_stdout
phase=Path(__file__).resolve().parents[3]/'docs/optimization/universal-od-research/phase2-4'
sys.path.insert(0,str(phase))
with redirect_stdout(sys.stderr):
    import serve24 as driver
    from candidate import model_hash
    from local import load,sha
    from gates import ledger
    released=load(phase/'evidence/run.json')
    if model_hash()!=released['model'] or sha(phase/'selections.json')!=released['selections']:
        raise RuntimeError('2.4 release mismatch')
    db=driver.network.connect()

def dispatch(op,p):
    if op=='case':
        if p['id'] not in driver.inputs():raise ValueError('未登记的 OD 编号')
        return driver.normalize(driver.query(p['id'],p.get('mode','strict')))
    if op=='pick':
        mode=p['mode'];vehicle=p['vehicle'];point=p['point'];mass=p.get('massT')
        if mode not in ('strict','simulation') or vehicle not in ('light','medium','heavy'):raise ValueError('核验模式或车型无效')
        if mass is not None and not (type(mass) in (int,float) and 0<mass<=150):raise ValueError('车辆总质量无效')
        if len(point)!=2 or not (110<point[0]<119 and 26<point[1]<35):raise ValueError('请在武汉范围内选择道路')
        result=driver.options(db,point,mode,vehicle,mass)
        for c in result['options']:
            if mode=='strict' and ((c['fraction']==0 and c['u'] in ledger()) or (c['fraction']==1 and c['v'] in ledger())):
                c.update(selectable=False,roadAccessEvidence='node_constraint')
        return result
    if op=='roads':
        return driver.roads(db,p['bounds'],'',driver.HELD)
    if op=='config':return driver.config()
    q=driver.normalize(p)
    if op=='comparison' and any('sid' not in q[k] for k in ('origin','destination')):raise ValueError('请先确认两端方向')
    if op=='comparison':return driver.archived_comparison(q)
    if op=='plan':
        result=driver.execute(q)
        for key,report in result['scenarios'].items():
            for r in report['routes']:
                if not r.get('audit') or key!='S0' and r['policyConflicts']:
                    raise RuntimeError('witness rejected')
        return result
    raise ValueError('未支持的操作')

for line in sys.stdin:
    try:
        msg=json.loads(line)
        with redirect_stdout(sys.stderr):value=dispatch(msg['op'],msg['body'])
        response=dict(ok=True,value=value)
        frame=json.dumps(response,ensure_ascii=False,separators=(',',':'),allow_nan=False)
    except (ValueError,KeyError,TypeError,IndexError,OverflowError):
        frame=json.dumps(dict(ok=False,error='请检查原始 OD、坐标、车型、日期与政策参数。'))
    except Exception:
        frame=json.dumps(dict(ok=False,error='研究引擎未能完成核验，未输出路线。'))
    print(frame,flush=True)

