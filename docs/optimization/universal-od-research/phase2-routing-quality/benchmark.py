"""Measure paired cold/hot process requests with unchanged budgets. Run after the correctness checks."""
import csv
import json
import math
import platform
from concurrent.futures import ProcessPoolExecutor
from time import perf_counter
from study import HERE
from preview import sample_request
from service import execute

def main():
    raw=sample_request()
    rows=[]
    for pair in range(1,31):
        with ProcessPoolExecutor(1) as pool:
            for condition in ('fresh-worker','resident-worker'):
                start=perf_counter()
                result=pool.submit(execute,raw).result()
                elapsed=(perf_counter()-start)*1000
                assert [s['status'] for s in result['scenarios'].values()]==['verified_feasible']*3
                assert result['workerPeakWorkingSet']>0
                rows.append(dict(pair=pair,condition=condition,processRoundtripMs=elapsed,workerPlanMs=result['workerMs'],peakWorkingSetBytes=result['workerPeakWorkingSet']))
    with (HERE/'worker-benchmark.csv').open('w',newline='',encoding='utf8') as f:
        writer=csv.DictWriter(f,fieldnames=list(rows[0]));writer.writeheader();writer.writerows(rows)
    print(platform.platform(),platform.processor(),platform.python_version(),len(rows))
if __name__=='__main__':main()
