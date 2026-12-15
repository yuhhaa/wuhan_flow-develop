"""Count city-intersecting XYZ addresses; do not extrapolate terrain or vector payload bytes."""
import math
import json
import csv
from shapely.geometry import shape,box
import shapely as sh
from prepare import OUT,D,writecsv

city=sh.union_all([shape(g) for g in json.loads((OUT/"districts.json").read_bytes()).values()])
w,s,e,n=city.bounds
samples=list(csv.DictReader((D/"tile-check.csv").open(encoding="utf-8-sig")))
rows=[["z","市界正面积XYZ","黄陂全支撑试瓦","试瓦总B","试瓦最大B"]]
for z in range(7,13):
    size=2**z
    def xy(x,y):
        return int((x+180)/360*size),int((1-math.asinh(math.tan(math.radians(y)))/math.pi)/2*size)
    def lat(y):
        return math.degrees(math.atan(math.sinh(math.pi*(1-2*y/size))))
    x0,y0=xy(w,n);x1,y1=xy(e,s)
    count=sum(city.intersection(box(x/size*360-180,lat(y+1),(x+1)/size*360-180,lat(y))).area>0
              for x in range(x0,x1+1) for y in range(y0,y1+1))
    sizes=[int(r["bytes"]) for r in samples if int(r["z"])==z]
    rows.append([z,count,len(sizes),sum(sizes),max(sizes,default=0)])
writecsv("deployment-grid.csv",rows)
print(rows)
