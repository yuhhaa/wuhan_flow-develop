import { useState } from "react";
interface Result {
  observations: number;
  restoredObservations: number;
  rawCsvBytes: number;
  canonicalParquetBytes: number;
  timeMaxErrorUs: number;
  b4MaxProjectedErrorM: number;
  orderingPreserved: boolean;
  lowCandidates: number;
  candidateOD: number;
  odConclusion: string;
  methods: {
    method: string;
    bytes: number;
    p95ProjectedM: number;
    speedMaeKmh: number | null;
  }[];
}
export function LocalGpsResults() {
  const [result, setResult] = useState<Result | null>(null),
    [error, setError] = useState("");
  if (!import.meta.env.VITE_LOCAL_GPS_TEST) return null;
  async function read() {
    try {
      const response = await fetch("/api/local-observations/results");
      if (!response.ok) throw Error();
      setResult(await response.json());
      setError("");
    } catch {
      setResult(null);
      setError("未能读取本机处理汇总，暂时无法展示结果。请先运行本地样本处理后重试。");
    }
  }
  return (
    <section className="content-card" aria-label="本地真实GPS压缩与OD结果">
      <h2>本地真实GPS压缩与OD结果</h2>
      <p>连续主样本的离线处理汇总。断点样本用于单独检查缺失时段显示。</p>
      <button onClick={() => void read()}>查看本地GPS压缩与OD结果</button>
      {error && <p role="status">{error}</p>}
      {result && (
        <>
          <p>
            原始观测 {result.observations} 点，B4 恢复{" "}
            {result.restoredObservations} 点。时间最大误差{" "}
            {result.timeMaxErrorUs} 微秒，顺序
            {result.orderingPreserved ? "保持" : "校验失败，恢复顺序不可靠，请核对原始时间后重新处理"}。
          </p>
          <p>
            逐点 CSV {result.rawCsvBytes.toLocaleString()} 字节；规范未压缩
            Parquet {result.canonicalParquetBytes.toLocaleString()} 字节。
          </p>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>编码</th>
                  <th>总字节</th>
                  <th>占逐点 CSV</th>
                  <th>占规范 Parquet</th>
                  <th>位置误差第 95 百分位（米）</th>
                  <th>速度平均绝对误差（km/h）</th>
                </tr>
              </thead>
              <tbody>
                {result.methods.map((m) => (
                  <tr key={m.method}>
                    <th>{m.method}</th>
                    <td>{m.bytes.toLocaleString()}</td>
                    <td>
                      {((100 * m.bytes) / result.rawCsvBytes).toFixed(1)}%
                    </td>
                    <td>
                      {((100 * m.bytes) / result.canonicalParquetBytes).toFixed(
                        1,
                      )}
                      %
                    </td>
                    <td>{m.p95ProjectedM.toFixed(3)}</td>
                    <td>{m.speedMaeKmh?.toFixed(3) ?? "缺失"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            B4 最大重建偏差 {result.b4MaxProjectedErrorM.toFixed(3)}{" "}
            投影米。B3/B4
            使用有损量化，投影误差衡量数值恢复，坐标系及地面定位精度未核验。小样本的包包含索引与合同，可能大于原文件。
          </p>
          <p>
            低速候选 {result.lowCandidates}，候选 OD {result.candidateOD}。
            {result.odConclusion}。
          </p>
          <p>
            精确恢复点及运行文件保留在本机私有目录。下面的固定合成实验是另一份数据。
          </p>
        </>
      )}
    </section>
  );
}
