"""Inventory the platform integration sources, reports and evidence from the repository root."""
from pathlib import Path
import csv
import hashlib
import re
import subprocess
import sys

root = Path(__file__).resolve().parents[3]
out = root / "docs/development/platform-integration"
changes = out / "changes.csv"
seal = out / "SHA256SUMS.txt"
existing = {
    "web/package.json":"增加整合启动、构建与预览命令",
    "web/src/app/App.tsx":"导航、数据准备与共享地图生命周期",
    "web/src/app/pages/Workspace.tsx":"同一地图容纳规划页和时间轴",
    "web/src/assistant/Chat.tsx":"本地研究方案摘要",
    "web/src/competition/PlannerPage.tsx":"保留原任务编辑器与批量实验的站内导航",
    "web/src/map/TrafficMap.tsx":"同图挂载、取点与设备降级",
    "web/src/map/sandbox/useCitySandbox.ts":"运输页三维连续性与资源错误回退",
}

def sha(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def files():
    paths = dict(existing)
    for directory, why in [
        (root / "web/src/platform","统一工作台界面、状态与业务接口"),
        (root / "web/scripts/platform","本地同源服务、回归和验收工具"),
        (out,"阶段 2.5 报告和实测证据"),
    ]:
        for p in directory.rglob("*"):
            if not p.is_file() or p in (changes,seal) or "__pycache__" in p.parts:
                continue
            if re.fullmatch(r"route-replay-\d+.csv", p.name):
                continue
            paths[p.relative_to(root).as_posix()] = why
    return paths

def generate():
    paths = files()
    source = subprocess.check_output(["git","rev-parse","HEAD"],cwd=root).decode().strip()
    lines = []
    with changes.open("w",encoding="utf-8-sig",newline="") as f:
        w = csv.writer(f)
        w.writerow(["path","status","baseline","oldSha256","sha256","bytes","purpose"])
        for name,why in sorted(paths.items()):
            p = root/name
            old = ""
            if name in existing:
                old = hashlib.sha256(subprocess.check_output(["git","show",source+":"+name],cwd=root)).hexdigest()
            digest = sha(p)
            w.writerow([name,"modified" if old else "added",source,old,digest,p.stat().st_size,why])
            lines.append(digest+"  "+name)
    lines.append(sha(changes)+"  "+changes.relative_to(root).as_posix())
    seal.write_text("\n".join(lines)+"\n", encoding="utf8")

def verify():
    rows = list(csv.DictReader(changes.open(encoding="utf-8-sig")))
    assert sorted(files()) == [row["path"] for row in rows]
    lines = seal.read_text().splitlines()
    assert len(lines) == len(rows)+1
    for line,row in zip(lines,rows):
        digest,name = line.split("  ",1)
        assert row["path"]==name and sha(root/name)==row["sha256"]==digest, name
        assert (root/name).stat().st_size==int(row["bytes"])
    assert lines[-1]==sha(changes)+"  "+changes.relative_to(root).as_posix()
    for p in out.glob("*.md"):
        for href in re.findall(r"\]\(([^)]+)\)", p.read_text(encoding="utf8")):
            if "://" not in href and not href.startswith("#"):
                assert (out/href.split("#")[0]).exists(), (p.name,href)
    print(len(rows),"changes,",len(lines),"SHA-256 checks passed. All local Markdown links resolve.")

if __name__=="__main__":
    if "--generate" in sys.argv:
        generate()
    verify()
