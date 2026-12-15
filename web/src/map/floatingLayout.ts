import { useLayoutEffect, useRef, useState } from "react";
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export const overlaps = (a: Rect, b: Rect, gap = 0) =>
  a.x < b.x + b.width + gap &&
  a.x + a.width + gap > b.x &&
  a.y < b.y + b.height + gap &&
  a.y + a.height + gap > b.y;
export function placeFloating(
  bounds: Rect,
  obstacles: Rect[],
  size: { width: number; height: number },
  target?: { x: number; y: number },
) {
  if (size.width > bounds.width || size.height > bounds.height) return null;
  const preferred = target || {
    x: bounds.x + bounds.width - size.width,
    y: bounds.y + bounds.height - size.height,
  };
  const clampX = (n: number) =>
    Math.max(bounds.x, Math.min(bounds.x + bounds.width - size.width, n));
  const clampY = (n: number) =>
    Math.max(bounds.y, Math.min(bounds.y + bounds.height - size.height, n));
  const xs = [
    clampX(preferred.x),
    bounds.x,
    bounds.x + bounds.width - size.width,
    ...obstacles.flatMap((o) => [o.x - size.width - 10, o.x + o.width + 10]),
  ].map(clampX);
  const ys = [
    clampY(preferred.y),
    bounds.y,
    bounds.y + bounds.height - size.height,
    ...obstacles.flatMap((o) => [o.y - size.height - 10, o.y + o.height + 10]),
  ].map(clampY);
  return (
    xs
      .flatMap((x) => ys.map((y) => ({ x, y, ...size })))
      .filter((r) => !obstacles.some((o) => overlaps(r, o, 8)))
      .sort(
        (a, b) =>
          Math.hypot(a.x - preferred.x, a.y - preferred.y) -
          Math.hypot(b.x - preferred.x, b.y - preferred.y),
      )[0] || null
  );
}
const selectors =
  ".filters,.analysis:not(.compact),.drawer,.map-tools,.map-heading,.map-legend,.map-status,.map-attribution,.analysis-toggle,.presentation-stats,.map-control-popover,.region-menu";
export function useFloatingLayout(
  width: number,
  height: number,
  preferred: { x: number; y: number } | null,
  kind: "card" | "control",
) {
  const preferredX = preferred?.x,
    preferredY = preferred?.y;
  const ref = useRef<HTMLElement>(null);
  const [layout, setLayout] = useState<
    Rect & { compact: boolean; available: boolean }
  >({ x: 0, y: 0, width, height, compact: false, available: false });
  useLayoutEffect(() => {
    const el = ref.current,
      workspace = el?.closest(".workspace");
    if (!el || !workspace) return;
    let frame = 0,
      disposed = false;
    const ro = new ResizeObserver(() => schedule());
    const observed = new Set<Element>();
    const measure = () => {
      if (disposed) return;
      const box = workspace.getBoundingClientRect();
      const items = [
        ...document.querySelectorAll<HTMLElement>(selectors),
      ].filter(
        (n) =>
          n !== el &&
          !n.contains(el) &&
          n.getBoundingClientRect().width > 0 &&
          getComputedStyle(n).visibility !== "hidden",
      );
      const rect = (n: Element): Rect => {
        const r = n.getBoundingClientRect();
        return {
          x: r.left - box.left,
          y: r.top - box.top,
          width: r.width,
          height: r.height,
        };
      };
      const panels = items.filter((n) =>
        n.matches(".filters,.analysis:not(.compact),.drawer"),
      );
      const left = Math.max(
        12,
        ...panels
          .filter((n) => n.matches(".filters"))
          .map((n) => rect(n).x + rect(n).width + 12),
      );
      const right = Math.min(
        box.width - 12,
        ...panels
          .filter((n) => !n.matches(".filters"))
          .map((n) => rect(n).x - 12),
      );
      const timeline = workspace.querySelector(".timeline");
      const bottom = timeline ? rect(timeline).y - 12 : box.height - 12;
      const bounds = {
        x: left,
        y: 12,
        width: Math.max(0, right - left),
        height: Math.max(0, bottom - 12),
      };
      const obstacles = items.filter((n) => !panels.includes(n)).map(rect);
      const target =
        preferredX !== undefined && preferredY !== undefined
          ? { x: preferredX * box.width, y: preferredY * box.height }
          : kind === "control"
            ? { x: right - width, y: 24 }
            : undefined;
      const full =
        placeFloating(bounds, obstacles, { width, height }, target) ||
        (kind === "card" && height > 200
          ? placeFloating(
              bounds,
              obstacles,
              { width: 230, height: 200 },
              target,
            )
          : null);
      const small =
        kind === "card" && !full
          ? placeFloating(
              bounds,
              obstacles,
              { width: 230, height: 86 },
              target,
            ) ||
            placeFloating(bounds, obstacles, { width: 200, height: 86 }, target)
          : null;
      const value = {
        ...(full || small || { x: left, y: 12, width, height }),
        compact: !full,
        available: !!(full || small),
      };
      setLayout((old) =>
        JSON.stringify(old) === JSON.stringify(value) ? old : value,
      );
      const current = new Set<Element>([workspace, ...items]);
      observed.forEach((n) => {
        if (!current.has(n)) {
          ro.unobserve(n);
          observed.delete(n);
        }
      });
      current.forEach((n) => {
        if (!observed.has(n)) {
          ro.observe(n);
          observed.add(n);
        }
      });
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const mo = new MutationObserver((records) => {
      if (
        records.some(
          (r) =>
            r.type === "attributes" ||
            [...r.addedNodes, ...r.removedNodes].some(
              (n) => n instanceof HTMLElement,
            ),
        )
      )
        schedule();
    });
    mo.observe(workspace, { childList: true, subtree: true });
    // Region selector uses a body portal; account for its insertion/removal too.
    mo.observe(document.body, { childList: true });
    const classes = new MutationObserver(schedule);
    classes.observe(workspace, {
      attributes: true,
      attributeFilter: ["class"],
    });
    window.addEventListener("resize", schedule);
    measure();
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      ro.disconnect();
      mo.disconnect();
      classes.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, [width, height, preferredX, preferredY, kind]);
  return { ref, layout };
}
