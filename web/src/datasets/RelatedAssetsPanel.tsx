import {FieldMenu} from '../components/FieldMenu'
import { importNotice } from './importNotice';
import {readableError} from '../components/terminology';
import { useState, useRef } from "react";
import type { Draft, AttributeRow } from "./configuration";
import {
  recognize,
  digestText,
  matchAttributes,
  parseRegions,
  trustedAssets,
} from "./configuration";
import { PreviewPanel } from "./PreviewPanel";
const noSegments: never[] = [];
export function RelatedAssetsPanel({
  draft,
  change,
}: {
  draft: Draft;
  change: (p: Partial<Draft>) => void;
}) {
  const [message, setMessage] = useState(""),
    [regionText, setRegionText] = useState(""),
    [nameKey, setNameKey] = useState("name"),
    [codeKey, setCodeKey] = useState("code"),
    [crs, setCrs] = useState("unknown");
  const latestRevision = useRef(draft.revision),
    fileTask = useRef(0);
  latestRevision.current = draft.revision;
  const joined =
    draft.attributes && draft.report
      ? matchAttributes(draft.report.segments, draft.attributes)
      : null;
  return (
    <section className="related-assets">
      <h2>配套配置</h2>
      <p className="muted">修改只进入草稿；重新校验并显式启用后生效。</p>
      <details>
        <summary>
          车辆属性关联{" "}
          <span>{draft.attributes ? "已加入草稿" : "按需配置"}</span>
        </summary>
        <p>
          使用合成车辆标识关联能源与车型。仅接受登记样例，不处理真实身份。
        </p>
        <details>
          <summary>属性文件字段说明</summary>
          <code>vehicle_token</code> 对应合成车辆标识，<code>energy</code> 对应能源，
          <code>vehicle_class</code> 对应车型。
        </details>
        <div className="inline-actions">
          {trustedAssets
            .filter((a) => a.kind === "attributes")
            .map((a) => (
              <a key={a.file} href={a.file} download>
                {a.label}
              </a>
            ))}
        </div>
        <label className="file-label">
          选择合成属性 JSON
          <input
            aria-label="选择合成属性"
            type="file"
            accept=".json"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const revision = draft.revision,
                task = ++fileTask.current;
              try {
                if (file.size > 32 * 1024 * 1024) throw Error("文件超过限制");
                const text = await file.text();
                const { digest } = await recognize(text, "attributes");
                if (
                  revision !== latestRevision.current ||
                  task !== fileTask.current
                )
                  return;
                const json = JSON.parse(text) as { rows: AttributeRow[] };
                change({
                  attributes: json.rows,
                  attributeVersion: digest.slice(0, 12),
                });
                setMessage("属性已加入草稿，请重新校验；尚未修改当前数据。");
              } catch (err) {
                setMessage(importNotice(err, 'attach'));
              }
            }}
          />
        </label>
        {joined && (
          <p>
            已匹配 {joined.matched} · 未匹配 {joined.unmatched} · 冲突{" "}
            {joined.conflicts} · 能源覆盖{" "}
            {(joined.energyCoverage * 100).toFixed(1)}% · 车型覆盖{" "}
            {(joined.classCoverage * 100).toFixed(1)}%
          </p>
        )}
        <p className="micro">
          覆盖率按去重后的车辆数计算。未匹配的属性保留为未知。若有冲突，请核对车辆属性后重新校验。
        </p>
        <button
          disabled={!draft.attributes}
          onClick={() =>
            change({ attributes: null, attributeVersion: "embedded" })
          }
        >
          恢复轨迹内属性
        </button>
      </details>
      <details>
        <summary>
          研究区域配置{" "}
          <span>{draft.regions ? "会话区域草稿" : "现有研究参考边界"}</span>
        </summary>
        <p>
          GeoJSON /
          WGS84，经度在前。支持面、多面、线、点及集合；线和点仅定位展示。不进行坐标转换或政策核验。
        </p>
        <a href="/geo/regions.geojson" download>
          下载现有研究区域样例
        </a>
        <label className="file-label">
          选择区域 GeoJSON
          <input
            type="file"
            aria-label="选择区域 GeoJSON"
            accept=".geojson,.json"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              if (f.size > 32 * 1024 * 1024) {
                setMessage("区域文件超过 32 MiB，未加入草稿。请选择较小的文件。");
                return;
              }
              const task = ++fileTask.current;
              let text: string;
              try {
                text = await f.text();
              } catch {
                if (task === fileTask.current)
                  setMessage("浏览器未能读取文件，未更改区域草稿。请检查访问权限后重新选择。");
                return;
              }
              if (task !== fileTask.current) return;
              setRegionText(text);
              setCrs("unknown");
              setMessage("区域文件已选，确认字段并校验后加入草稿。");
            }}
          />
        </label>
        <div className="mapping-row">
          <label>
            坐标约定
            <FieldMenu
              aria-label="区域坐标约定"
              value={crs}
              onChange={(e) => setCrs(e.target.value)}
            >
              <option value="unknown">尚未确认</option>
              <option value="EPSG:4326">已确认 WGS84（经度、纬度）</option>
            </FieldMenu>
          </label>
          <label>
            名称字段
            <input
              value={nameKey}
              onChange={(e) => setNameKey(e.target.value)}
            />
          </label>
          <label>
            编码字段
            <input
              value={codeKey}
              onChange={(e) => setCodeKey(e.target.value)}
            />
          </label>
          <button
            disabled={!regionText || crs !== "EPSG:4326"}
            onClick={async () => {
              try {
                const regions = parseRegions(regionText, nameKey, codeKey);
                const digest = await digestText(JSON.stringify(regions));
                change({
                  regions,
                  regionVersion: `region-${digest.slice(0, 12)}`,
                });
                setMessage("区域已加入草稿，待核验；请重新校验轨迹配置。");
              } catch (e) {
                setMessage(importNotice(e, 'attach'));
              }
            }}
          >
            校验并加入区域草稿
          </button>
        </div>
        {draft.regions && (
          <>
            <PreviewPanel segments={noSegments} regions={draft.regions} />
            <p>
              {new Set(draft.regions.map((r) => r.properties.code)).size}{" "}
              份参考边界 · 研究参考 / 待核验。覆盖外区域不会补齐车辆。
            </p>
          </>
        )}
        <button
          onClick={() =>
            change({ regions: null, regionVersion: "research-20260922" })
          }
        >
          恢复原区域配置
        </button>
      </details>
      <details>
        <summary>
          高级配置 · 地图资源 <span>只读</span>
        </summary>
        <p>
          汉口本地 OSM 片区 · 2026-09-22 · WGS84 / ODbL。道路 419 条、建筑 548
          处；水系含长江轮廓。研究边界独立配置。
        </p>
        <p>
          当前没有完整城区底图或资源管理服务，暂不开放任意
          URL。颜色、粒子大小和尾迹位于地图显示设置。
        </p>
      </details>
      {message && <p role="status">{readableError(message,'关联文件格式未能识别，未更新草稿。请核对字段后重新选择。')}</p>}
    </section>
  );
}
