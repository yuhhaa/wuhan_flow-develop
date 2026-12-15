"""Compare derived labels against canonical synthetic observations. Export counts only."""
from collections import Counter
from audit_geometry import intervals


def agreement(raw, recovered):
    return dict(reference=len(raw), restored=len(recovered), both=len(raw & recovered),
                added=len(recovered - raw), lost=len(raw - recovered))


def fidelity(tracks, region, stops_a, stops_b, od_a, od_b, roads_a, roads_b, stats_a, stats_b, access):
    def hour(t):
        return int((t // 3600000000 + 8) % 24)

    def associations(matches):
        return Counter((hour(tracks[j]['times'][i]), edges) for j, i, edges in matches)

    left, right = associations(roads_a), associations(roads_b)
    hour_rows = []
    for h in sorted({hour(t) for track in tracks for t in track['times'][:-1]}):
        a = {k for k in roads_a if hour(tracks[k[0]]['times'][k[1]]) == h}
        b = {k for k in roads_b if hour(tracks[k[0]]['times'][k[1]]) == h}
        hour_rows.append(dict(hourShanghai=h, **agreement(a, b),
                              intervals=sum(hour(t)==h for track in tracks for t in track['times'][:-1]),
                              countL1=sum(abs(left[k]-right[k]) for k in left.keys()|right.keys() if k[0]==h)))
    def events(which):
        result = {}
        for j, track in enumerate(tracks):
            times, seq = track['times'], track[which]
            for i, (a, b) in enumerate(zip(seq, seq[1:])):
                for n, (lo, hi) in enumerate(intervals(a, b, region)):
                    for kind, f in [('entry', lo), ('exit', hi)]:
                        if 0 < f < 1:
                            result[j,i,n,kind] = times[i] + f*(times[i+1]-times[i])
        return result
    a,b=events('observed'),events('restored')
    def local_sec(t):
        return (t/1e6+8*3600)%86400
    def near(t, width):
        return min(abs(local_sec(t)-v) for v in (25200,68400)) <= width
    def active(t):
        return 25200 <= local_sec(t) < 68400
    shared=a.keys() & b.keys()
    boundaries={}
    for w in (60,300):
        pa={k for k,t in a.items() if near(t,w)}
        pb={k for k,t in b.items() if near(t,w)}
        boundaries[str(w)]=dict(nearSwitchCrossings=agreement(pa,pb),
                                observationsNearSwitch=sum(near(t,w) for track in tracks for t in track['times']),
                                classificationChanged=sum(active(a[k])!=active(b[k]) for k in shared & (pa|pb)))
    largest = max(shared,key=lambda k: abs(a[k]-b[k]),default=None)
    shifted = None
    if largest is not None and a[largest]!=b[largest]:
        offset=25200-local_sec((a[largest]+b[largest])/2)
        shifted=dict(constructed=True,appliedOffsetSeconds=offset,referenceActive=active(a[largest]+offset*1e6),
                     recoveredActive=active(b[largest]+offset*1e6),kind=largest[-1])
    return dict(reference='canonical synthetic derived labels; no ground truth',
                constructedSwitchTest=shifted,odEndpoints=agreement(od_a,od_b),lowIntervals=agreement(stops_a,stops_b),
                roadSequence=agreement(roads_a,roads_b),observedIntervalDecisions=stats_a,
                restoredIntervalDecisions=stats_b,odAccess=access,hourly=hour_rows,
                crossings={k:agreement({v for v in a if v[-1]==k},{v for v in b if v[-1]==k})
                           for k in ['entry','exit']},
                maxInterpolatedTimeShiftS=max((abs(a[k]-b[k])/1e6 for k in shared),default=None),
                crossingChanged5minBucket=sum(a[k]//300000000!=b[k]//300000000 for k in shared),
                assumedWindow=[25200,68400],nearBoundary=boundaries)
