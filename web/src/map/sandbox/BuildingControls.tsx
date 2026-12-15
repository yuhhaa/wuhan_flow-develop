import {FieldMenu} from '../../components/FieldMenu'
import { buildingWindows, uses, type BuildingFilter } from "./lod1";
import "./building-controls.css";
import {hasBatch2A} from "./buildingTrial";

const districts =
  "江岸区 江汉区 硚口区 汉阳区 武昌区 青山区 洪山区 东西湖区 汉南区 蔡甸区 江夏区 黄陂区 新洲区".split(
    " ",
  );

export function BuildingControls({
  value,
  onChange,
  frame,
}: {
  value: BuildingFilter;
  onChange: (filter: BuildingFilter) => void;
  frame: (area: string) => void;
}) {
  return (
    <details className="lod1-controls">
      <summary>{hasBatch2A ? "首批与扩展建筑" : "首批建筑"} · 取景与筛选</summary>
      <label>
        取景区域
        <FieldMenu aria-label="制作窗口" value="" onChange={(e) => frame(e.target.value)}>
          <option value="">选择取景位置</option>
          {Object.keys(buildingWindows).map((n) => (
            <option key={n}>{n}</option>
          ))}
        </FieldMenu>
      </label>
      <label>
        行政区
        <FieldMenu
          value={value.district}
          onChange={(e) => onChange({ ...value, district: e.target.value })}
        >
          <option value="">全部行政区</option>
          {districts.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </FieldMenu>
      </label>
      <label>
        建筑用途
        <FieldMenu
          value={value.kind}
          onChange={(e) => onChange({ ...value, kind: e.target.value })}
        >
          <option value="">全部用途</option>
          {Object.entries(uses).map(([k, n]) => (
            <option key={k} value={k}>
              {n}
            </option>
          ))}
        </FieldMenu>
      </label>
      <label>
        最低高度
        <FieldMenu
          value={value.minHeight}
          onChange={(e) =>
            onChange({ ...value, minHeight: Number(e.target.value) })
          }
        >
          {[0, 12, 30, 60, 100, 150].map((n) => (
            <option key={n} value={n}>
              {n ? n + " 米" : "全部高度"}
            </option>
          ))}
        </FieldMenu>
      </label>
      <small>点击建筑可查看 OSM 编号与高度来源。筛选仅作用于普通建筑。</small>
    </details>
  );
}
