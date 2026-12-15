"""Open polygon interior on the recorded binary64 WGS84 coordinates, using rational predicates."""
from fractions import Fraction
from functools import lru_cache

def cross(x,y,u,v):
    return x*v-y*u

@lru_cache(50000)
def rational(point):
    return tuple(map(Fraction,point))

class ExactPolygon:
    def __init__(self,poly):
        assert poly.geom_type=="Polygon"
        self.rings=[]
        for ring in (poly.exterior,*poly.interiors):
            pts=list(ring.coords);self.rings.append([(a,b,rational(a),rational(b)) for a,b in zip(pts,pts[1:])])

    def inside(self,x,y):
        bits=[]
        for ring in self.rings:
            parity=False
            for _,__,(ax,ay),(bx,by) in ring:
                if min(ay,by)>y or max(ay,by)<y:continue
                orient=cross(bx-ax,by-ay,x-ax,y-ay)
                if not orient and min(ax,bx)<=x<=max(ax,bx):return False
                if (ay>y)!=(by>y) and (orient>0)==(by>ay):parity=not parity
            bits.append(parity)
        return bits[0] and not any(bits[1:])

    def spans(self,a,b):
        ax,ay=rational(a);bx,by=rational(b);dx,dy=bx-ax,by-ay
        if not (dx or dy):return []
        cuts={Fraction(0),Fraction(1)}
        x0,x1=sorted((a[0],b[0]));y0,y1=sorted((a[1],b[1]))
        for ring in self.rings:
            for c,e,(cx,cy),(ex,ey) in ring:
                if max(c[0],e[0])<x0 or min(c[0],e[0])>x1 or max(c[1],e[1])<y0 or min(c[1],e[1])>y1:continue
                sx,sy=ex-cx,ey-cy;rx,ry=cx-ax,cy-ay
                det=cross(dx,dy,sx,sy)
                if det:
                    t=cross(rx,ry,sx,sy)/det; u=cross(rx,ry,dx,dy)/det
                    if 0<t<1 and 0<=u<=1:cuts.add(t)
                elif cross(rx,ry,dx,dy)==0:
                    for X,Y in ((cx,cy),(ex,ey)):
                        t=(X-ax)/dx if dx else (Y-ay)/dy
                        if 0<t<1:cuts.add(t)
        out=[];points=sorted(cuts)
        for lo,hi in zip(points,points[1:]):
            mid=(lo+hi)/2
            if self.inside(ax+mid*dx,ay+mid*dy):out.append((float(lo),float(hi)))
        return out

