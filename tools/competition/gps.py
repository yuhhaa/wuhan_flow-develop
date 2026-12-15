"""Local GPS codec adapter. Only the built-in synthetic experiment has a public DTO."""
import argparse
import hashlib
import json
import os
import shutil
import sys
import subprocess
import tempfile
import time
import tracemalloc
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PRIVATE = ROOT / "private/competition"
KINDS = ("segment", "motion", "low", "region", "turn")
DEFAULT = Path("D:/school/车流/专利/11.7/research_patent_gps_joint_encoding")


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def dump(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False), encoding="utf-8")


def load_runtime(prototype, run):
    # The original writer confines output to its own root. Stage the few required
    # modules under the private run directory and preserve that protection.
    src = run / "runtime/src"
    src.mkdir(parents=True)
    files = [prototype / "src" / (n + ".py") for n in ("common", "codec", "query", "input_data", "semantics")]
    files += [prototype.parent / "research_v12_gps_data_products/src" / (n + ".py") for n in ("cleaning", "spatial")]
    for f in files:
        shutil.copyfile(f, src / f.name)
    sys.path[:0] = [str(src), str(prototype.parent / "dependencies")]
    sys.dont_write_bytecode = True
    return {f.name: digest(f) for f in files}


def fixture(pd, np):
    rng = np.random.default_rng(20261119)
    rows = []
    for vehicle in range(8):
        x = 114.28 + vehicle * .001
        for i in range(1536):
            speed = 0.6 if i % 160 < 22 else 21 + 6 * np.sin(i / 15)
            x += speed / 3.6 * 10 / 96000
            rows.append((vehicle, 1795046400000000 + i * 10000000, x, 30.59 + .0004 * np.sin(i / 17) + rng.normal(0,.000002), i // 512, i % 289 != 0, speed))
    data = pd.DataFrame(rows, columns=["vehicle","t_us","lon","lat","segment","usable","speed"])
    duplicate = data.iloc[[200]].copy()
    conflict = data.iloc[[400]].copy()
    conflict["lon"] += .01
    invalid = data.iloc[[600]].copy()
    invalid["lat"] = 95
    return pd.concat([data,duplicate,conflict,invalid], ignore_index=True)


def read_import(args, pd, read_table):
    if args.input.suffix.lower() == ".parquet":
        frame = read_table(args.input)
    elif args.input.name.lower().endswith((".csv", ".csv.gz")):
        frame = pd.read_csv(args.input, dtype=str)
    else:
        raise ValueError("支持 CSV、CSV.GZ 和 Parquet")
    mapping = json.loads(args.mapping.read_text(encoding="utf-8")) if args.mapping else {}
    frame = frame.rename(columns=mapping)
    required = ["vehicle","t_us","lon","lat","segment","usable","speed"]
    if frame.columns.duplicated().any() or not set(required).issubset(frame):
        raise ValueError("映射字段不完整或重复")
    frame = frame[required].copy()
    if frame.vehicle.isna().any() or frame.segment.isna().any():
        raise ValueError("缺少匿名车辆或分段标识")
    frame["vehicle"] = pd.factorize(frame.vehicle)[0]
    frame["segment"] = pd.factorize(frame.segment)[0]
    frame["t_us"] = pd.to_numeric(frame.t_us, errors="coerce") * {"us":1,"ms":1000,"s":1000000}[args.time_unit]
    for col in ["lon","lat","speed"]:
        frame[col] = pd.to_numeric(frame[col], errors="coerce")
    if args.speed_unit == "m/s":
        frame["speed"] *= 3.6
    flags = frame.usable.astype(str).str.lower()
    if not flags.isin(["0","1","true","false"]).all():
        raise ValueError("速度标志须为明确布尔值")
    frame["usable"] = flags.isin(["1","true"])
    return frame


def run_experiment(args, directory):
    hashes = load_runtime(args.prototype, directory)
    from common import pd, np, read_table, duckdb
    from input_data import prepare
    from codec import encode, decode
    from query import query
    from semantics import extract, signatures
    cfg = json.loads((args.prototype / "config.json").read_text(encoding="utf-8"))
    if args.input:
        if args.crs not in ("WGS84", "unverified"):
            raise ValueError("导入前须声明坐标基准状态及时间、速度单位")
        source_hash=digest(args.input)
        frame = read_import(args,pd,read_table)
        if digest(args.input)!=source_hash:raise ValueError("导入期间文件发生变化")
        source = "local_authorized_input"
    elif args.registered:
        record = json.loads((args.prototype / "evidence/input.json").read_text(encoding="utf-8"))
        sample = Path(record["source"])
        if digest(sample) != record["sha256"]:
            raise ValueError("原型授权样本指纹不符")
        frame = read_table(sample)
        source_hash=record["sha256"]
        source = "registered_private_sample"
    else:
        frame = fixture(pd,np)
        source_hash=None
        source = "synthetic_20261119"
    points, rejected, audit = prepare(frame,cfg)
    if points.empty:
        raise ValueError("没有通过质量检查的点")
    reference = extract(points,cfg)[0]
    audit = {k:v for k,v in audit.items() if k in ("input_rows","accepted_unique_observations","quarantined_rows","duplicate_rows_removed","vehicles","fragments","supported_speed_rows")}
    audit["unknown_speed"] = len(points)-audit["supported_speed_rows"]
    audit["abnormal_source_speed"] = int(((frame.speed < 0) | (frame.speed > 130)).sum())
    audit["reasons"] = {str(k):int(v) for k,v in rejected.reason.value_counts().items()}
    report = {"schema":"wf-gps-experiment-1","source":source,"audit":audit,"methods":[]}
    if args.input and args.crs == "unverified":
        report["coordinateReference"] = "unverified source lon/lat; numeric EPSG3857 transform only, not geographic alignment truth"
    original = directory / "canonical-uncompressed.parquet"
    with duckdb.connect(config={"threads":1}) as con:
        con.register("points",points)
        started = time.perf_counter()
        con.execute("COPY points TO ? (FORMAT PARQUET, COMPRESSION UNCOMPRESSED, ROW_GROUP_SIZE 8192)",[str(original)])
        write_ms = (time.perf_counter()-started)*1000
    loaded = read_table(original)
    if not np.array_equal(loaded[points.columns].to_numpy(),points.to_numpy()):
        raise ValueError("规范无损对照回读不一致")
    report["canonical"] = {"parquetUncompressedBytes":original.stat().st_size,"writeMs":write_ms}
    totals = {}
    for method in ("B0","B2","B3","B4"):
        bundle = directory / "runtime" / method
        measurement = encode(points,bundle,method,cfg)
        start = time.perf_counter()
        decoded = decode(bundle)
        decode_ms = (time.perf_counter()-start)*1000
        if not all(np.array_equal(points[k],decoded[k]) for k in ("vehicle","fragment","obs_id","t_us","speed_valid")):
            raise RuntimeError("恢复身份、时间或速度掩码校验失败")
        actual = extract(decoded,cfg)[0]
        observed = points[["x_m","y_m"]].to_numpy()
        restored = decoded[["x_m","y_m"]].to_numpy()
        valid = points.speed_valid.to_numpy()
        agreement = {}
        for kind in KINDS:
            expected, got = signatures(reference,kind), signatures(actual,kind)
            started = time.perf_counter()
            hits, trace = query(bundle,kind)
            elapsed = (time.perf_counter()-started)*1000
            indexed = signatures(hits,kind)
            agreement[kind] = {"expected":len(expected),"decodedMissing":len(expected-got),"decodedExtra":len(got-expected),
                               "indexMissing":len(expected-indexed),"indexExtra":len(indexed-expected),"queryMs":elapsed,"rows":len(hits),"bodyRead":trace["body_points_decoded"]}
        if method == "B4" and source == "synthetic_20261119":
            # One continuous synthetic fragment. Local projected offsets only.
            part = points.fragment == points.fragment.iloc[0]
            ids = np.flatnonzero(part)[:128]
            report["profile"] = {"observed":(observed[ids]-observed[ids[0]]).round(2).tolist(),"restored":(restored[ids]-observed[ids[0]]).round(2).tolist()}
            start_us = int(points.t_us.min())
            for hour in range(5):
                totals[str(hour)] = {k:len(query(bundle,k,start_us+hour*3600000000,start_us+(hour+1)*3600000000)[0]) for k in KINDS}
        tracemalloc.start()
        decode(bundle)
        _, peak = tracemalloc.get_traced_memory()
        tracemalloc.stop()
        report["methods"].append({"method":method,"bytes":measurement["bytes"],"encodeMs":measurement["encode_s"]*1000,"decodeMs":decode_ms,
                                 "p95ProjectedM":float(np.quantile(np.linalg.norm(observed-restored,axis=1),.95)),"speedMaeKmh":float(np.abs(points.speed_value.to_numpy()[valid]-decoded.speed_value.to_numpy()[valid]).mean()) if valid.any() else None,
                                 "decodePythonPeakBytes":peak,"candidates":agreement})
    report["windows"] = totals
    dump(directory/"summary.json",report)
    dump(directory/"provenance.json",{"modules":hashes,"contractSha256":digest(args.prototype/"config.json"),"source":source,
         "sourceSha256":source_hash,"canonicalSha256":digest(original),"b4Files":{p.name:digest(p) for p in sorted((directory/"runtime/B4").iterdir()) if p.is_file()}})
    if args.publish_synthetic:
        if source != "synthetic_20261119":
            raise ValueError("仅内置合成样例可输出网页报告")
        target = ROOT/"web/public/competition/gps-synthetic.json"
        target.parent.mkdir(exist_ok=True)
        temporary = target.with_suffix(".tmp")
        dump(temporary,report)
        os.replace(temporary,target)


def query_existing(args):
    run = args.run.resolve()
    if not run.is_relative_to(PRIVATE.resolve()) or not (run/"provenance.json").is_file():
        raise ValueError("需要本机受控运行目录")
    # Load trusted external code, never execute modules supplied by a bundle.
    sys.path[:0] = [str(args.prototype/"src"),str(args.prototype.parent/"dependencies")]
    from query import query
    from codec import decode
    from common import duckdb, pd
    folder = run/"runtime"/(args.restore or "B4")
    recorded = json.loads((folder/"contract.json").read_text(encoding="utf-8"))
    expected = json.loads((args.contract or args.prototype/"config.json").read_text(encoding="utf-8"))
    if recorded["config"] != expected:
        raise ValueError("候选合同变化，需要重新编码")
    if args.restore:
        decoded = decode(folder)
        decoded["speed_kmh"] = decoded.speed_value.where(decoded.speed_valid, pd.NA)
        decoded = decoded.drop(columns=["speed_value"])
        destination = Path(tempfile.mkdtemp(prefix="restored-",dir=run))/"observations.parquet"
        with duckdb.connect(config={"threads":1}) as con:
            con.register("decoded",decoded)
            con.execute("COPY decoded TO ? (FORMAT PARQUET, COMPRESSION ZSTD)",[str(destination)])
        print(json.dumps({"observations":len(decoded),"file":str(destination.relative_to(PRIVATE))}))
        return
    if args.start is not None and args.end is not None and args.start >= args.end:
        raise ValueError("查询窗口须为正长度")
    rows, trace = query(folder,args.kind,args.start,args.end)
    print(json.dumps({"count":len(rows),**trace}))


def choose_input():
    # Keep the local path and entire payload outside the browser process.
    import tkinter as tk
    from tkinter import filedialog, messagebox
    window = tk.Tk()
    window.withdraw()
    window.attributes("-topmost", True)
    try:
        name = filedialog.askopenfilename(parent=window,title="选择获准本机处理的 GPS 文件",filetypes=[("GPS", "*.csv *.csv.gz *.parquet")])
        if not name:
            return None
        ok = messagebox.askokcancel("核对 GPS 输入","请确认有权本机处理此文件，坐标为 WGS84。默认字段 vehicle、t_us、lon、lat、segment、usable、speed；其他列名需预先配置映射。",parent=window)
        return Path(name) if ok else None
    finally:
        window.destroy()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--prototype",type=Path,default=Path(os.environ.get("WF_GPS_PROTOTYPE",DEFAULT)))
    group = ap.add_mutually_exclusive_group()
    group.add_argument("--input",type=Path)
    group.add_argument("--choose",action="store_true")
    group.add_argument("--registered",action="store_true")
    group.add_argument("--run",type=Path)
    ap.add_argument("--crs",choices=["WGS84","unverified"])
    ap.add_argument("--mapping",type=Path)
    ap.add_argument("--time-unit",choices=["s","ms","us"],default="us")
    ap.add_argument("--speed-unit",choices=["km/h","m/s"],default="km/h")
    ap.add_argument("--kind",choices=KINDS,default="low")
    ap.add_argument("--restore",choices=["B0","B2","B3","B4"],help="独立解码到同一私有运行目录，投影米与 UTC 微秒")
    ap.add_argument("--start",type=int)
    ap.add_argument("--end",type=int)
    ap.add_argument("--contract",type=Path)
    ap.add_argument("--publish-synthetic",action="store_true")
    ap.add_argument("--review",action="store_true",help="进一步在受控目录提取候选 OD、核对路段并生成地图回放")
    args=ap.parse_args()
    if args.restore and not args.run:
        ap.error("--restore 需要 --run")
    if args.run:
        query_existing(args)
        return
    if args.publish_synthetic and (args.input or args.registered or args.choose):
        ap.error("私有输入禁止导出到网页")
    if args.choose:
        args.input = choose_input()
        if not args.input:
            print("CANCELLED")
            return
        args.crs = "WGS84"
    PRIVATE.mkdir(parents=True,exist_ok=True)
    run = Path(tempfile.mkdtemp(prefix="gps-",dir=PRIVATE))
    run_experiment(args,run)
    if args.review and args.crs == "unverified":
        raise ValueError("坐标基准未核验，拒绝自动道路关联；可在本机核对压缩和候选。")
    if args.review:
        subprocess.run([sys.executable,"-B",str(Path(__file__).with_name("research.py")),"--run",str(run),"--prototype",str(args.prototype)],check=True)
    print(f"完成 {run.relative_to(ROOT)}")

if __name__ == "__main__":
    main()
