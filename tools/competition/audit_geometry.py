"""Independent ray parity and segment clipping for small offline certificates (WGS84 lon/lat)."""
def rings(geometry):
    return [r for poly in (geometry['coordinates'] if geometry['type']=='MultiPolygon' else [geometry['coordinates']]) for r in poly]
def inside(x,y,paths):
    n=0
    for ring in paths:
        for (ax,ay),(bx,by) in zip(ring,ring[1:]):
            if min(ax,bx)<=x<=max(ax,bx) and min(ay,by)<=y<=max(ay,by) and abs((bx-ax)*(y-ay)-(by-ay)*(x-ax))<1e-17:
                return False
            if (ay>y)!=(by>y) and x<ax+(y-ay)*(bx-ax)/(by-ay):n+=1
    return n%2==1
def intervals(a,b,geometry):
    geo=geometry['coordinates']; paths=rings(geometry)
    # Cache geometric preparations by object identity, with a reference to avoid id reuse.
    key=id(geo)
    if key not in _bounds:
        pts=[p for r in paths for p in r]
        _bounds[key]=(geo,min(p[0] for p in pts),min(p[1] for p in pts),max(p[0] for p in pts),max(p[1] for p in pts))
    _,left,bottom,right,top=_bounds[key]
    if max(a[0],b[0])<left or max(a[1],b[1])<bottom or min(a[0],b[0])>right or min(a[1],b[1])>top:return []
    dx,dy=b[0]-a[0],b[1]-a[1]
    fractions={0.,1.}
    for ring in paths:
        for c,e in zip(ring,ring[1:]):
            ex,ey=e[0]-c[0],e[1]-c[1]; den=dx*ey-dy*ex
            if abs(den)<1e-16:continue
            x,y=c[0]-a[0],c[1]-a[1]
            f,u=(x*ey-y*ex)/den,(x*dy-y*dx)/den
            if 0<f<1 and 0<=u<=1:fractions.add(f)
    cuts=sorted(fractions)
    return [(lo,hi) for lo,hi in zip(cuts,cuts[1:]) if inside(a[0]+dx*(lo+hi)/2,a[1]+dy*(lo+hi)/2,paths)]
_bounds={}
