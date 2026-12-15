"""Read-only, opt-in research CLI. No network access or changes to map/planning defaults."""
import argparse
import json
from network import VERSION, connect, choices, diagnosis, split_overlay
from topology import Topology

def main():
    parser=argparse.ArgumentParser(description="WUHAN FLOW 道路接入研究入口")
    sub=parser.add_subparsers(dest="command",required=True)
    pick=sub.add_parser("pick",help="列出 75 米内的道路、层级、方向和权限")
    pick.add_argument("lon",type=float);pick.add_argument("lat",type=float)
    check=sub.add_parser("connect",help="按已确认的起终点、物理段、方向检查静态连接")
    for point in ("origin","destination"):
        check.add_argument("--"+point,nargs=4,required=True,metavar=("LON","LAT","SEGMENT","SIGN"))
    args=parser.parse_args()
    with connect() as db:
        if args.command=="pick":
            cs=choices(db,args.lon,args.lat)
            result={"diagnosis":diagnosis(db,args.lon,args.lat,cs),"candidates":cs}
        else:
            picks={}
            for side in ("origin","destination"):
                x,y,sid,sign=getattr(args,side)
                options=choices(db,float(x),float(y))
                hit=next((c for c in options if c["sid"]==int(sid) and c["direction"]==int(sign)),None)
                if hit is None:parser.error(side+" selection is outside 75 m or direction unavailable")
                if hit["status"]!="allowed":parser.error(side+" truck access not established: "+hit["status"])
                picks[side]=hit
            overlay=split_overlay(db,picks)
            graph=Topology(db,True)
            path=graph.witness(picks["origin"],picks["destination"])
            result=dict(status="connected_static" if path else "strict_network_disconnected",picks=picks,
                overlay=overlay,directedSegmentSequence=path,scope="confirmed road-access subset; no temporal policy search")
        print(json.dumps({"network":VERSION,**result},ensure_ascii=False,indent=2))
if __name__=="__main__":main()
