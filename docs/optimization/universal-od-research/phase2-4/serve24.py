"""Local phase 2.4 map and independent candidate endpoint."""
from local import *
import argparse,csv,re,json
from concurrent.futures import ProcessPoolExecutor
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from urllib.parse import urlsplit,parse_qs
from candidate import execute,VERSION
from study import network,LL,normalize
from access import options,PREVIOUS,HELD
from replay24 import query,choices
from contracts import inputs
from preview import config as prior_config
BASE="/phase24"
HERE=HERE24

def config():
    settings=prior_config()
    settings["version"]=VERSION
    settings["presets"]={}
    for name,case in (("江汉至汉阳 · 禁行绕行","OD1167"),("武昌至洪山 · 门禁待核","OD0235"),("东西湖 · 道路拆分","OD0001")):
        endpoints=choices()[case]
        settings["presets"][name]=[[*endpoints[k]["point"],endpoints[k]["sid"],endpoints[k]["direction"]] for k in ("origin","destination")]
    return settings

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
            properties=dict(sid=r["id"],way=r["way"],name=r["name"],state="conditional" if r["id"] in held else r["status"],mapped=r["status"] in ("allowed","conditional","unknown") and r["reason"]!="held_relation")))
    return {"features":features,"overview":False}

def alternative_query(q):
    import candidate
    if candidate._worker is None:candidate._worker=candidate.Worker()
    w=candidate._worker
    original=w.run(q,diagnose=False)
    if original["status"]!="directed_disconnected":return {"alternative":None,"attempts":0}
    answer,_=w.diagnostics(q).candidates(w,q,original["snaps"],limit=24)
    return answer

def archived_comparison(q):
    for case,ends in choices().items():
        if ends["origin"]!=q["origin"] or ends["destination"]!=q["destination"]:continue
        if normalize(query(case,q["mode"]))!=q:continue
        p=OLD/"evidence/witnesses"/(case+"-"+q["mode"]+".json.gz")
        if p.exists():return dict(available=True,case=case,report=load(p))
    return dict(available=False)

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
                "overview":(HERE/"overview.geojson","application/geo+json"),
                "coverage":(HERE/"coverage.geojson","application/geo+json"),"districts":(PREVIOUS/"districts.geojson","application/geo+json")}
            if key in {"maplibre-gl.mjs","maplibre-gl-shared.mjs","maplibre-gl-worker.mjs"}:
                return self.respond((ROOT/"web/node_modules/maplibre-gl/dist"/key).read_bytes(),"text/javascript")
            if key in assets:
                p,kind=assets[key];return self.respond(p.read_bytes(),kind)
            if url.path=="/favicon.ico":return self.respond(b"","image/x-icon",204)
            if key=="config":return self.respond(config())
            if key.startswith("case/"):
                case=key.split("/")[-1]
                if not re.fullmatch(r"OD\d{4}",case):raise ValueError("输入 OD0001 至 OD1188")
                if case not in inputs():raise ValueError("OD 编号未登记")
                ends={k:dict(lon=c["point"][0],lat=c["point"][1],sid=c.get("sid"),sign=c.get("direction")) for k,c in choices()[case].items()}
                return self.respond({"input":inputs()[case],"ends":ends})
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
    parser=argparse.ArgumentParser();parser.add_argument("--port",type=int,default=5426);port=parser.parse_args().port
    with ProcessPoolExecutor(1) as pool,ThreadingHTTPServer(("127.0.0.1",port),Handler) as server:
        server.pool=pool;server.held=HELD
        print(f"http://127.0.0.1:{port}/routing",flush=True);server.serve_forever()
if __name__=="__main__":main()
