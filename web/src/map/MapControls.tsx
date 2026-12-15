import {FieldMenu} from '../components/FieldMenu'
import { useEffect, useRef, useState } from "react";
import { Compass, Leaf, Lightbulb, Box, Map as MapIcon, X } from "lucide-react";
import { useApp } from "../stores/app";
import type { RoadLightingMode } from "../stores/displaySettings";
import { useOrientation, orient, rotateBy } from "./orientation";
import { useFloatingLayout } from "./floatingLayout";
import { Range } from "../components/ui";
import "./map-controls.css";
export function RoadLightingSelect({ quick = false }: { quick?: boolean }) {
  const mode = useApp((s) => s.style.roadLightingMode);
  return (
    <label className="field-label">
      道路亮灯方式
      <FieldMenu
        aria-label={quick ? "快捷道路亮灯方式" : "道路亮灯方式"}
        value={mode}
        onChange={(e) =>
          useApp
            .getState()
            .setStyle({ roadLightingMode: e.target.value as RoadLightingMode })
        }
      >
        <option value="off">关闭（默认）</option>
        <option value="manual">手动常亮</option>
        <option value="playing">仅播放时亮</option>
      </FieldMenu>
    </label>
  );
}
export function DimensionButton({enabled,toggle}:{enabled:boolean;toggle:()=>void}) {
  return (
    <button
      title={enabled ? "返回二维分析地图" : "打开三维城市沙盘"}
      aria-label="切换二维/三维"
      aria-pressed={enabled}
      onClick={toggle}
    >
      {enabled ? <Box /> : <MapIcon />}
      <small>{enabled ? "3D" : "2D"}</small>
    </button>
  );
}
export function MapControlButtons({
  onOpen,
}: {
  onOpen: (panel: "camera" | "lighting") => void;
}) {
  const visible = useApp((s) => s.style.carbonVisible);
  return (
    <>
      <button
        title="旋转地图或调整俯仰角"
        aria-label="视角"
        onClick={() => onOpen("camera")}
      >
        <Compass />
      </button>
      <button
        title="设置道路高亮方式"
        aria-label="道路亮灯"
        onClick={() => onOpen("lighting")}
      >
        <Lightbulb />
      </button>
      <button
        title={visible ? "隐藏碳减排卡片" : "恢复碳减排卡片"}
        aria-label="碳减排卡片"
        aria-pressed={visible}
        onClick={() => useApp.getState().setStyle({ carbonVisible: !visible })}
      >
        <Leaf />
      </button>
    </>
  );
}
export function MapControlPopover({
  panel,
  onClose,
}: {
  panel: "camera" | "lighting";
  onClose: () => void;
}) {
  const camera = useOrientation();
  const { ref, layout } = useFloatingLayout(
    258,
    panel === "camera" ? 266 : 142,
    null,
    "control",
  );
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const old = document.activeElement as HTMLElement;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close.current();
      }
    };
    const outside = (e: PointerEvent) => {
      if (
        !ref.current?.contains(e.target as Node) &&
        !(e.target as Element).closest(".map-tools")
      )
        close.current();
    };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", outside);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", outside);
      old?.focus();
    };
  }, [ref]);
  return (
    <aside
      ref={ref}
      className="map-control-popover panel"
      role="dialog"
      aria-label={panel === "camera" ? "地图视角" : "道路亮灯"}
      style={{
        left: layout.x,
        top: layout.y,
        width: layout.width,
        height: layout.height,
        visibility: layout.available ? "visible" : "hidden",
      }}
    >
      <header>
        <b>{panel === "camera" ? "地图视角" : "道路亮灯"}</b>
        <button aria-label="关闭地图控件" onClick={onClose}>
          <X size={15} />
        </button>
      </header>
      {panel === "camera" ? (
        <>
          <Range
            label="水平旋转"
            value={Math.round(camera.bearing) % 360}
            min={0}
            max={360}
            unit="°"
            onChange={(bearing) => orient({ bearing })}
          />
          <Range
            label="俯仰角度"
            value={Math.round(camera.pitch)}
            min={0}
            max={60}
            unit="°"
            onChange={(pitch) => orient({ pitch })}
          />
          <div className="camera-actions">
            <button onClick={() => rotateBy(-45)}>向左45°</button>
            <button onClick={() => rotateBy(45)}>向右45°</button>
            <button onClick={() => orient({ bearing: 0 }, true)}>回正北</button>
            <button onClick={() => orient({ pitch: 0 }, true)}>俯视</button>
            <button onClick={() => orient({ pitch: 45 }, true)}>斜视</button>
          </div>
          <p>
            右键 / Ctrl 拖动旋转和俯仰；左键平移，滚轮缩放。回正北只改朝向。
          </p>
        </>
      ) : (
        <>
          <RoadLightingSelect quick />
          <p>只控制专题道路，保留普通底图和粒子。</p>
        </>
      )}
    </aside>
  );
}
export function useMapControlPanel() {
  return useState<"camera" | "lighting" | null>(null);
}
