"""Streaming window-by-window census of the public synthetic replay, no particle sampling."""
import gzip
import json
from collections import Counter
from pathlib import Path
from statistics import median

root = Path(__file__).resolve().parents[2]
source = root / 'web/public/demo/daily-v2.0.2-citywide-independent-demand-2000/independent-windows-v1'
output = {}
for scenario in ('baseline','policy'):
    hours, roads, region_hits = [], set(), Counter()
    for hour in range(24):
        with gzip.open(source / f'{scenario}-{hour:02}.json.gz','rt',encoding='utf8') as handle:
            frame = json.load(handle)
        speeds, departures, zones = [], 0, set()
        activity = frame['activity']
        for row in activity['rows']:
            template = activity['templates'][row[3]]
            if not frame['start'] <= row[4] < frame['end'] or not template['edge_id'].startswith('osm-'):
                continue
            if template['speed'] <= 0:
                continue
            speeds.append(template['speed'])
            roads.add(template['edge_id'])
            zones.update(template['region_ids'])
            region_hits.update(template['region_ids'])
        for vehicle in frame['vehicles']:
            departures += sum(stage['phase'] in ('outbound','inbound') and frame['start'] <= stage['start'] < frame['end']
                              for stage in vehicle['stages'])
        speeds.sort()
        hours.append({'hour':hour,'departedLegs':departures,'movingSegmentsStarting':len(speeds),'zoneCount':len(zones),
                      'speedKmhP10P50P90':[speeds[len(speeds)//10],median(speeds),speeds[len(speeds)*9//10]] if speeds else None})
    output[scenario]={'hours':hours,'distinctDirectedRoadLabels':len(roads),'movingSegmentRegionHits':region_hits,
                      'departedLegs':sum(h['departedLegs'] for h in hours)}
(root / 'docs/algorithm-audit/evidence/traffic.json').write_text(json.dumps(output,indent=2),encoding='utf8')
