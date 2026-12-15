"""Register already supplied policy illustrations as explicit reference faces.

No endpoint chord, hull or official GIS is generated.  The rings come from the
printed red outline; the local affine registration is approximate and is only
for synthetic demonstration analysis.  Source pictures remain in the local
policy-reference extraction.  Re-run from the repository root.
"""
import hashlib
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

BASE = Path('tmp/policy-reference/相关政策及思考')
OUT = Path('tools/geo-source/policy')
SPECS = [
    dict(code='LS-02', image='image3.png', seed=[300, 250], dilation=4, anchors=[
        # Printed interchange centres matched to the existing OSM source.
        ([119, 499], [114.32118, 30.46035], '三环线 / 珞狮南路', ['osm-175962771', 'osm-98572392']),
        ([414, 470], [114.41475, 30.46721], '三环线 / 光谷大道', ['osm-98985976', 'osm-170316098']),
        ([411, 425], [114.41523, 30.48056], '高新二路 / 光谷大道', ['osm-170316103', 'osm-240970197']),
        ([519, 429], [114.45015, 30.47807], '高新二路 / 三环线', ['osm-160216159', 'osm-107313725']),
        ([516, 301], [114.44921, 30.51299], '三环线 / 珞喻东路', ['osm-963260849', 'osm-175959100']),
    ]),
    dict(code='LS-04', image='image4.png', seed=[300, 180], dilation=4, anchors=[
        ([474, 28], [114.3933646, 30.6489707], '临江大道 / 建设八路', ['osm-368398374', 'osm-205312564']),
        ([517, 108], [114.3976826, 30.6422716], '和平大道 / 建设八路', ['osm-105177384', 'osm-368398374']),
        ([110, 376], [114.3542584, 30.6162001], '和平大道 / 图示西南控制路口（罗家港走廊参考）', ['osm-607703837', 'osm-607883590']),
        ([360, 201], [114.3817888, 30.6338881], '和平大道 / 冶金大道邻近路口', ['osm-683836679', 'osm-456207702']),
    ]),
    dict(code='LS-03', image='image5.png', seed=[300, 180], dilation=4, anchors=[
        ([100, 92], [114.4093957, 30.6116109], '团结大道 / 杨春湖路', ['osm-175731133', 'osm-175728232']),
        ([459, 35], [114.4214969, 30.6133314], '团结大道 / 白云路', ['osm-103285440', 'osm-233487227']),
        ([522, 282], [114.423372, 30.6063411], '和谐路 / 白云路邻近路口', ['osm-175728198', 'osm-233487295']),
        ([183, 389], [114.4123344, 30.6031603], '和谐路 / 杨春湖路', ['osm-175731133', 'osm-233487222']),
    ]),
    dict(code='LS-07', image='image7.png', seed=[220, 300], dilation=4, anchors=[
        ([132, 68], [114.3060402, 30.3790534], '金龙大街 / 武昌大道', ['osm-116582225', 'osm-1029014705']),
        ([234, 70], [114.316681, 30.3789301], '金龙大街 / 文化大道', ['osm-233731367', 'osm-116582225']),
        ([238, 167], [114.3169142, 30.3703835], '谭鑫培路 / 文化大道', ['osm-28529655', 'osm-233731367']),
        ([50, 465], [114.2978613, 30.3438888], '纸坊大街 / 武昌大道', ['osm-105568268', 'osm-104631372']),
    ]),
    dict(code='LS-05', image='image6.png', seed=[300, 200], dilation=4, anchors=[
        ([65, 121], [114.113897, 30.6347059], '金山大道 / 九通路（南段路口）', ['osm-709176394', 'osm-709176387']),
        ([527, 96], [114.1537793, 30.636961], '金山大道 / 张柏路（政策列名张柏公路的邻近参考）', ['osm-77769921', 'osm-77769918']),
        ([141, 349], [114.1231701, 30.6194639], '东西湖大道 / 七雄路', ['osm-104679321', 'osm-299070337']),
        ([509, 332], [114.1511721, 30.620982], '张公堤 / 东西湖大道邻近端点（已采集道路缺口约192m）', ['osm-229772476', 'osm-104679321']),
    ]),
]


def simplify(points, tolerance):
    if len(points) <= 2:
        return points
    a, b = np.array(points[0]), np.array(points[-1])
    v = b - a
    norm = np.dot(v, v)
    ds = [np.linalg.norm(np.array(q) - a - v * max(0, min(1, np.dot(np.array(q) - a, v) / norm))) if norm else np.linalg.norm(np.array(q) - a) for q in points]
    i = int(np.argmax(ds))
    return simplify(points[:i + 1], tolerance)[:-1] + simplify(points[i:], tolerance) if ds[i] > tolerance else [points[0], points[-1]]


for spec in SPECS:
    src = BASE / spec['image']
    im = np.asarray(Image.open(src).convert('RGB')).astype(float)
    red = (im[:, :, 0] > 200) & (im[:, :, 1] < 120) & (im[:, :, 2] < 130)
    # Close printed dash gaps, extract the enclosed component, undo dilation.
    n = spec['dilation']
    mask = ndimage.binary_erosion(ndimage.binary_fill_holes(ndimage.binary_dilation(red, iterations=n)), iterations=n)
    labels, _ = ndimage.label(mask)
    x, y = spec['seed']
    assert labels[y, x], f'{spec["code"]}: printed outline did not enclose seed'
    area = ndimage.binary_fill_holes(labels == labels[y, x])
    assert 10000 < area.sum() < im.shape[0] * im.shape[1] * .7
    edges = {}
    for y, x in np.argwhere(area):
        for a, b, ny, nx in [((x, y), (x + 1, y), y - 1, x), ((x + 1, y), (x + 1, y + 1), y, x + 1), ((x + 1, y + 1), (x, y + 1), y + 1, x), ((x, y + 1), (x, y), y, x - 1)]:
            if ny < 0 or nx < 0 or ny >= area.shape[0] or nx >= area.shape[1] or not area[ny, nx]:
                edges[a] = b
    start = min(edges)
    ring, p = [start], edges[start]
    while p != start:
        ring.append(p)
        p = edges[p]
    ring.append(start)
    mid = len(ring) // 2
    ring = simplify(ring[:mid + 1], 2.5)[:-1] + simplify(ring[mid:], 2.5)
    merc = lambda p: [p[0], math.degrees(math.log(math.tan(math.pi / 4 + math.radians(p[1]) / 2)))]
    anchors = spec['anchors']
    a = np.array([[*p, 1] for p, _, _, _ in anchors])
    b = np.array([merc(q) for _, q, _, _ in anchors])
    fit = np.linalg.lstsq(a, b, rcond=None)[0]
    coords = []
    for p in ring:
        lon, lat = np.array([*p, 1]) @ fit
        coords.append([round(float(lon), 7), round(math.degrees(2 * math.atan(math.exp(math.radians(lat))) - math.pi / 2), 7)])
    coords[-1] = coords[0]
    residual = np.linalg.norm((a @ fit - b) * np.array([95700, 95700]), axis=1)
    result = {
        'code': spec['code'], 'geometry': {'type': 'Polygon', 'coordinates': [coords]},
        'boundary_status': 'policy_map_reference',
        'geometry_source': f'相关政策及思考.docx / {spec["image"]}（用户已提供政策范围图示，红色外轮廓）',
        'accuracy_note': '图示配准演示分析参考面，非正式测绘GIS；打印虚线闭合/像素拾取/路口对应/底图坐标差异存在误差，控制点残差不等于边界精度；仅用于合成演示，不用于官方面积、实测流量或法律通行判断',
        'registration': {'source_path': src.as_posix(), 'source_sha256': hashlib.sha256(src.read_bytes()).hexdigest(), 'method': 'printed-outline-morphology-4px-affine-mercator-v1', 'anchors': [{'pixel': p, 'coordinate': q, 'description': label, 'source_way_ids': ids} for p, q, label, ids in anchors], 'pixel_ring': [[int(x), int(y)] for x, y in ring], 'fit': fit.tolist(), 'anchor_residual_m': residual.tolist()},
    }
    (OUT / f'map-reference-{spec["code"]}.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(spec['code'], {'vertices': len(coords), 'anchor_residual_m': residual.tolist(), 'bounds': [min(p[0] for p in coords), min(p[1] for p in coords), max(p[0] for p in coords), max(p[1] for p in coords)]})
