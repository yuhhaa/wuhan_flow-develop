"""Loopback-only research API and map; one dedicated planning process. Run python -B preview.py."""
import argparse
import csv
import re
from concurrent.futures import ProcessPoolExecutor
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import json
from urllib.parse import urlsplit,parse_qs
from study import HERE,ROOT,network,VERSION,pick,LL,normalize,jsonfile
from service import execute
from access import options,PREVIOUS,HELD

BASE="/phase22"
WUHAN=ROOT/"web/public/geo/regions.geojson"
def config():
    geo=jsonfile(WUHAN)["features"]
    lt=next(f["geometry"] for f in geo if f["properties"]["code"]=="LT-01")
    x,y=114.30524735,30.5502408
    box={"type":"Polygon","coordinates":[[[x-.00007,y-.00007],[x+.00007,y-.00007],[x+.00007,y+.00007],[x-.00007,y+.00007],[x-.00007,y-.00007]]]}
    return dict(version=VERSION,zones={"LT-01 工程参考面":lt,"武昌实路 · 局部试验窗":box},
        districts=list(jsonfile(network.DISTRICTS)),presets={
        "武昌 · 平行通道对照":[[114.3055803,30.5498828,228913,1],[114.3059739,30.5506708,228932,1]],
        "汉阳 · 桃花街同段":[[114.2167552543,30.5511279329,42209,1],[114.2183817543,30.5507401829,42209,1]],
        "新洲 · 权限待核":[[114.8080224,30.8322553,0,0],[114.8085,30.8325,0,0]]})

def sample_request():
    cfg=config()
    a,b=cfg["presets"]["武昌 · 平行通道对照"]
    c=lambda p:dict(point=p[:2],sid=p[2],direction=p[3])
    return dict(date="2026-10-25",depart=68310,window=1800,deadline=5400,maxDetour=60,
        vehicle="medium",energy="fuel",objective="distance",origin=c(a),destination=c(b),
        rules=[dict(id="武昌试验窗",geometry=list(cfg["zones"].values())[1],mode="occupancy",start=25200,end=68400,
        margin=0,weekdays=list(range(7)),vehicles=["medium","heavy"],exempt=["electric"],**{"from":"2026-01-01","to":"2026-12-31"})])

def roads(db,bounds,district,held):
    w,s,e,n=map(float,bounds.split(","))
    if not (110<w<e<119 and 26<s<n<35):return {"features":[],"overview":True}
    if e-w>.12 or n-s>.1:return {"features":[],"overview":True}
    corners=[network.XY.transform(x,y) for x in (w,e) for y in (s,n)]
    xx,yy=zip(*corners)
    rows=db.execute("""select s.id,way,seq,ax,ay,bx,by,status,district,w.name,w.highway,w.reason from box b
        join seg s on s.id=b.id join way w on s.way=w.id where xmin<=? and xmax>=?
        and ymin<=? and ymax>=? and (?='' or s.district=?) limit 10001""",
        (max(xx),min(xx),max(yy),min(yy),district,district)).fetchall()
    if len(rows)>10000:return {"features":[],"overview":True}
    features=[]
    for r in rows:
        features.append(dict(type="Feature",geometry=dict(type="LineString",coordinates=[LL.transform(r["ax"],r["ay"]),LL.transform(r["bx"],r["by"])]),
            properties=dict(sid=r["id"],way=r["way"],name=r["name"],state="conditional" if r["id"] in held else r["status"],mapped=r["status"] in ("allowed","conditional","unknown") and r["reason"]!="unsupported_turn_relation")))
    return {"features":features,"overview":False}

def alternative_query(q):
    import service
    if service._worker is None:service._worker=service.Worker()
    w=service._worker
    original=w.run(q,diagnose=False)
    if original["status"]!="directed_disconnected":return {"alternative":None,"attempts":0}
    answer,_=w.diagnostics(q).candidates(w,q,original["snaps"],limit=24)
    return answer

def archived_comparison(q):
    from contracts import A,load
    from service import baseline_requests,digest
    case=baseline_requests().get(digest(q))
    path=A/"evidence/witnesses"/(case+"-simulation.json.gz") if case else None
    if not path or not path.exists():return {"available":False}
    report=load(path)
    return {"available":True,"case":case,"report":report} if report["request"]==q else {"available":False}

class Handler(BaseHTTPRequestHandler):
    def respond(self,body,kind="application/json",status=200):
        if kind=="application/json":body=json.dumps(body,ensure_ascii=False,allow_nan=False).encode()
        self.send_response(status);self.send_header("Content-Type",kind+"; charset=utf-8")
        self.send_header("Content-Length",str(len(body)));self.send_header("Cache-Control","no-store")
        self.send_header("X-Content-Type-Options","nosniff");self.end_headers();self.wfile.write(body)
    def do_GET(self):
        url=urlsplit(self.path);params=parse_qs(url.query)
        try:
            if url.path in ("/","/routing","/workspace",BASE+"/view"):
                return self.respond((HERE/"view.html").read_bytes(),"text/html")
            key=url.path.removeprefix(BASE+"/")
            assets={"view.js":(HERE/"view.js","text/javascript"),"view.css":(HERE/"view.css","text/css"),
                "map.css":(ROOT/"web/node_modules/maplibre-gl/dist/maplibre-gl.css","text/css"),
                "coverage":(PREVIOUS/"coverage.geojson","application/geo+json"),"districts":(PREVIOUS/"districts.geojson","application/geo+json")}
            if key in {"maplibre-gl.mjs","maplibre-gl-shared.mjs","maplibre-gl-worker.mjs"}:
                return self.respond((ROOT/"web/node_modules/maplibre-gl/dist"/key).read_bytes(),"text/javascript")
            if key in assets:
                p,kind=assets[key];return self.respond(p.read_bytes(),kind)
            if key=="gallery/compare.html":
                page=(HERE/key).read_text("utf8").replace("../../phase2-1-routing-simulation/evidence/witnesses/","../archive/")
                return self.respond(page.encode(),"text/html")
            case_pattern=r"OD(?:0376|1154|1167|1168)"
            if re.fullmatch(r"gallery/"+case_pattern+r"-(?:A|B)\.png",key):
                return self.respond((HERE/key).read_bytes(),"image/png")
            if re.fullmatch(r"gallery/"+case_pattern+r"-camera\.json",key):
                return self.respond(jsonfile(HERE/key))
            if re.fullmatch(r"(?:evidence/witnesses|archive)/"+case_pattern+r"-simulation\.json\.gz",key):
                from contracts import A
                path=(A/"evidence/witnesses"/key.split("/")[-1]) if key.startswith("archive/") else HERE/key
                return self.respond(path.read_bytes(),"application/gzip")
            if key=="config":return self.respond(config())
            if key.startswith("case/"):
                case=key.split("/")[-1]
                if not re.fullmatch(r"OD\d{4}",case):raise ValueError("输入 OD0001 至 OD1188")
                with (HERE.parent/"od-inputs.csv").open(encoding="utf-8-sig") as f:
                    row=next((r for r in csv.DictReader(f) if r["id"]==case),None)
                if not row:raise ValueError("OD 编号未登记")
                with (HERE/"evidence"/"sealed-snaps.csv").open(encoding="utf-8-sig") as f:
                    ends={r["side"]:r for r in csv.DictReader(f) if r["id"]==case}
                return self.respond({"input":row,"ends":ends})
            db=network.connect()
            try:
                if key=="pick":
                    mass=params.get("massT",[""])[0]
                    result=options(db,[float(params["lon"][0]),float(params["lat"][0])],params.get("mode",["strict"])[0],
                        params.get("vehicle",["medium"])[0],float(mass) if mass else None)
                    return self.respond(result)
                if key=="roads":return self.respond(roads(db,params["bounds"][0],params.get("district",[""])[0],self.server.held))
            finally:db.close()
            self.respond({"error":"找不到该研究资源"},status=404)
        except (ValueError,TypeError,KeyError,IndexError) as exc:self.respond({"error":str(exc)},status=400)
        except (BrokenPipeError,ConnectionResetError,ConnectionAbortedError):pass
    def do_POST(self):
        handlers={BASE+"/plan":execute,BASE+"/alternatives":alternative_query,BASE+"/comparison":archived_comparison}
        if self.path not in handlers:return self.respond({"error":"未登记的路径"},status=404)
        origin=self.headers.get("Origin")
        if origin and urlsplit(origin).hostname not in ("127.0.0.1","localhost"):return self.respond({"error":"仅本机研究入口"},status=403)
        try:
            length=int(self.headers.get("Content-Length","0"))
            if not 0<length<=500000:raise ValueError("请求体大小无效")
            q=normalize(json.loads(self.rfile.read(length)))
            self.respond(self.server.pool.submit(handlers[self.path],q).result())
        except (ValueError,KeyError,TypeError,IndexError) as exc:self.respond({"status":"unsupported_data","error":"输入不支持 "+str(exc)},status=400)
        except (BrokenPipeError,ConnectionResetError,ConnectionAbortedError):pass
        except Exception as exc:self.respond({"error":"研究计算失败 "+str(exc)},status=500)
    def log_message(self,*args):pass

def main():
    parser=argparse.ArgumentParser();parser.add_argument("--port",type=int,default=5395);port=parser.parse_args().port
    with ProcessPoolExecutor(1) as pool,ThreadingHTTPServer(("127.0.0.1",port),Handler) as server:
        server.pool=pool;server.held=HELD
        print(f"http://127.0.0.1:{port}/routing",flush=True);server.serve_forever()
if __name__=="__main__":main()
