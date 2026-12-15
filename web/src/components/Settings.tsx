import {FieldMenu} from './FieldMenu'
import { DemoDatasetSwitch } from "../demo/DemoDatasetSwitch";
import { Drawer, Section, Range, Toggle, energyLabels } from "./ui";
import { operationNames } from "./terminology";
import { useApp, defaultStyle } from "../stores/app";
import {
  visualPresets,
  glowPalettes,
  type VisualPreset,
  type GlowPalette,
} from "../traffic/visualPresets";
import { RoadLightingSelect } from "../map/MapControls";
import { useOrientation, setDimension } from "../map/orientation";
export function Settings() {
  const camera = useOrientation();
  const { style, setStyle, active } = useApp();
  const representation = active?.odSchedule
    ? "aggregate"
    : style.representation;
  return (
    <Drawer title="显示设置">
      <p className="micro">
        显示项不改统计；独立演示入口会切换数据集并重算结果。
      </p>
      <details className="glow-settings" open>
        <summary>道路与流动</summary>
        <RoadLightingSelect />
        <label className="field-label">
          高亮范围
          <FieldMenu
            aria-label="高亮范围"
            value={style.highlightScope}
            onChange={(e) =>
              setStyle({
                highlightScope: e.target.value as "major" | "secondary",
              })
            }
          >
            <option value="major">主要道路（默认）</option>
            <option value="secondary">主要及次要道路</option>
          </FieldMenu>
        </label>
        <label className="field-label">
          显示预设
          <FieldMenu
            aria-label="显示预设"
            value={style.visualPreset}
            onChange={(e) => {
              const preset = e.target.value as VisualPreset;
              const p = visualPresets[preset];
              setStyle({
                visualPreset: preset,
                glowIntensity: p.glowIntensity,
                roadWidth: p.roadWidth,
                trail: p.trail,
              });
            }}
          >
            {Object.entries(visualPresets).map(([key, p]) => (
              <option key={key} value={key}>
                {p.name}
              </option>
            ))}
          </FieldMenu>
        </label>
        <label className="field-label">
          道路配色
          <FieldMenu
            aria-label="道路配色"
            value={style.glowPalette}
            onChange={(e) =>
              setStyle({ glowPalette: e.target.value as GlowPalette })
            }
          >
            {Object.entries(glowPalettes).map(([key, p]) => (
              <option key={key} value={key}>
                {p.name}
              </option>
            ))}
          </FieldMenu>
        </label>
        <Range
          label="道路辉光亮度"
          value={style.glowIntensity}
          min={0}
          max={1.3}
          step={0.1}
          onChange={(glowIntensity) => setStyle({ glowIntensity })}
        />
        <Range
          label="道路不透明度"
          value={style.roadOpacity}
          min={0.1}
          max={1}
          step={0.1}
          onChange={(roadOpacity) => setStyle({ roadOpacity })}
        />
        <Range
          label="道路线宽"
          value={style.roadWidth}
          min={0.5}
          max={1.3}
          step={0.1}
          unit="×"
          onChange={(roadWidth) => setStyle({ roadWidth })}
        />
        <Toggle
          label="显示流动粒子"
          checked={style.particles}
          onChange={() => setStyle({ particles: !style.particles })}
        />
        <Range
          label="粒子大小"
          value={style.particleDisplayScale}
          min={0.5}
          max={3}
          step={0.1}
          unit="×"
          disabled={!style.particles}
          onChange={(particleDisplayScale) =>
            setStyle({ particleDisplayScale })
          }
        />
        <button onClick={() => setStyle({ particleDisplayScale: 1 })}>
          恢复粒子默认比例
        </button>
        <Toggle
          label="粒子缩放跟随地图"
          checked={style.particleFollowMap}
          onChange={() =>
            setStyle({ particleFollowMap: !style.particleFollowMap })
          }
        />
        <Range
          label="粒子尾迹强度"
          value={style.trailIntensity}
          min={0}
          max={1}
          step={0.1}
          onChange={(trailIntensity) => setStyle({ trailIntensity })}
        />
        <p className="micro">
          高亮线表示当前视野内的主要道路。车流颜色和时段通过次数单独显示。
        </p>
      </details>
      <details className="glow-settings">
        <summary>成果浮层</summary>
        <Toggle
          label="显示碳减排卡片"
          checked={style.carbonVisible}
          onChange={() => setStyle({ carbonVisible: !style.carbonVisible })}
        />
        <Range
          label="成果卡背景透明度"
          value={style.carbonOpacity}
          min={0.55}
          max={0.85}
          step={0.05}
          onChange={(carbonOpacity) => setStyle({ carbonOpacity })}
        />
        <button onClick={() => setStyle({ carbonCardPosition: null })}>
          恢复成果卡位置
        </button>
        <p className="micro">
          来源：独立合成演示估算。仅所选时段合计；不随播放累加。口径在卡片内查看，暂无获准真实成果可选。
        </p>
      </details>
      <Section title="车流演示">
        <DemoDatasetSwitch />
      </Section>
      <Section title="车流表达">
        {!active?.odSchedule && (
          <div className="segmented">
            <button
              disabled={!!active?.odSchedule}
              className={representation === "aggregate" ? "active" : ""}
              onClick={() =>
                setStyle({
                  representation: "aggregate",
                  colorBy: style.colorBy === "volume" ? "volume" : "energy",
                })
              }
            >
              演示聚合
            </button>
            <button
              className={representation === "trips" ? "active" : ""}
              onClick={() => setStyle({ representation: "trips" })}
            >
              {active?.odSchedule ? "多点往返" : "演示轨迹"}
            </button>
          </div>
        )}
        <label className="field-label">
          着色方式
          <FieldMenu
            aria-label="着色方式"
            value={style.colorBy}
            onChange={(e) =>
              setStyle({ colorBy: e.target.value as typeof style.colorBy })
            }
          >
            <option value="volume">
              {active?.odSchedule ? "统一流动色" : "按当前时段的通过次数"}
            </option>
            <option value="energy">按能源类别</option>
            <option value="class">按车辆类别</option>
            <option
              value="speed"
              disabled={!active?.odSchedule && representation === "aggregate"}
            >
              按合成速度
            </option>
            <option
              value="operation"
              disabled={!active?.odSchedule && representation === "aggregate"}
            >
              按片段运行模式
            </option>
          </FieldMenu>
        </label>
        {representation === "aggregate" && (
          <p className="micro">
            聚合先按模式筛选，始终保留类别与方向分组；切换着色只改变点的颜色，不改变位置或数量。
          </p>
        )}
      </Section>
      <Section title="粒子与尾迹">
        <p className="micro">缩远时合并附近的模拟车辆，放大后显示更多独立符号。统计面板始终按所选区域和时段计算。</p>
        <label className="field-label">
          代表比例
          <FieldMenu
            aria-label="代表比例"
            value={
              active?.odSchedule ? Math.min(4, style.weight) : style.weight
            }
            disabled={representation === "trips"}
            onChange={(e) => setStyle({ weight: Number(e.target.value) })}
          >
            {(active?.odSchedule ? [1, 2, 4] : [1, 5, 10, 20]).map((v) => (
              <option key={v} value={v}>
                1粒子最多代表 {v} {active?.odSchedule ? "辆模拟车" : "次通过记录"}
              </option>
            ))}
          </FieldMenu>
        </label>
        <Range
          label="尾迹时长"
          value={style.trail}
          min={2}
          max={12}
          unit=" s"
          onChange={(trail) => setStyle({ trail })}
        />
        <Range
          label="轨迹透明度"
          value={style.opacity}
          min={0.2}
          max={1}
          step={0.05}
          onChange={(opacity) => setStyle({ opacity })}
        />
        <Range
          label="亮度"
          value={style.brightness}
          min={0.5}
          max={1.5}
          step={0.1}
          onChange={(brightness) => setStyle({ brightness })}
        />
      </Section>
      <Section title="地图图层">
        <Toggle
          label="三维视角"
          checked={camera.pitch > 0.1}
          onChange={() => setDimension(camera.pitch <= 0.1)}
        />
        <Toggle
          label="建筑轮廓拉伸"
          checked={style.buildings}
          onChange={() => setStyle({ buildings: !style.buildings })}
        />
        <Toggle label="缺失高度使用示意拉伸" checked={style.illustrativeBuildings} onChange={() => setStyle({illustrativeBuildings:!style.illustrativeBuildings})} />
        <p className="micro">优先使用开放地图记录的高度。缺少高度时按每层 3 米估算，楼层也缺失时示意为 18 米。在线建筑高度也可能是估计值。</p>
        <Range
          label="建筑透明度"
          value={style.buildingOpacity}
          min={0.1}
          max={1}
          step={0.05}
          onChange={(buildingOpacity) => setStyle({ buildingOpacity })}
        />
        <Toggle
          label="显示全部参考边界"
          checked={style.regions}
          onChange={() => setStyle({ regions: !style.regions })}
        />
        <Toggle
          label="选区填色"
          checked={style.selectedRegionFill}
          onChange={() => setStyle({ selectedRegionFill: !style.selectedRegionFill })}
        />
        <Range
          label="区域底色透明度"
          value={style.regionFillOpacity}
          min={0.06}
          max={0.18}
          step={0.01}
          disabled={!style.selectedRegionFill}
          onChange={(regionFillOpacity) => setStyle({ regionFillOpacity })}
        />
        <button onClick={() => setStyle({ selectedRegionFill: true, regionFillOpacity: 0.12 })}>
          恢复选区默认样式
        </button>
        <details className="micro">
          <summary>汉口样例建筑的高度依据</summary>
          本地样例共 548 个建筑轮廓。其中 529 个按 18 米示意，13 个按楼层数乘以 3 米估算，
          6 个采用开放地图记录的高度。该统计仅适用于汉口样例。
        </details>
      </Section>
      <details>
        <summary>能源 / 运行模式配色</summary>
        {Object.entries(style.energyColors).map(([k, v]) => (
          <label className="color-field" key={k}>
            {energyLabels[k as keyof typeof energyLabels] ?? "未知"}
            <input
              type="color"
              aria-label={`${energyLabels[k as keyof typeof energyLabels] ?? "未知"}能源配色`}
              value={v}
              onChange={(e) =>
                setStyle({
                  energyColors: { ...style.energyColors, [k]: e.target.value },
                })
              }
            />
          </label>
        ))}
        {Object.entries(style.modeColors).map(([k, v]) => (
          <label className="color-field" key={k}>
            {operationNames[k as keyof typeof operationNames] ?? "未分类"}
            <input
              type="color"
              aria-label={`${operationNames[k as keyof typeof operationNames] ?? "未分类"}运行模式配色`}
              value={v}
              onChange={(e) =>
                setStyle({
                  modeColors: { ...style.modeColors, [k]: e.target.value },
                })
              }
            />
          </label>
        ))}
      </details>
      <button
        className="wide"
        onClick={() => setStyle(structuredClone(defaultStyle))}
      >
        恢复默认显示
      </button>
    </Drawer>
  );
}
