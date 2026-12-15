export function mapProbe() {
  window.__THREE_DEVTOOLS__ = new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener("observe", ({ detail }) => {
    if (detail.isWebGLRenderer || detail.info?.memory)
      window.siteRenderer = new WeakRef(detail);
    if (detail.isScene) window.siteScene = new WeakRef(detail);
  });
  const proto = WebGL2RenderingContext.prototype;
  window.siteGL = {};
  for (const k of ["Buffer", "Texture", "Program"]) {
    const made = new WeakSet(),
      create = proto["create" + k],
      drop = proto["delete" + k];
    window.siteGL[k] = 0;
    proto["create" + k] = function (...args) {
      const obj = create.apply(this, args);
      if (obj) {
        made.add(obj);
        window.siteGL[k]++;
      }
      return obj;
    };
    proto["delete" + k] = function (obj) {
      if (obj && made.delete(obj)) window.siteGL[k]--;
      return drop.call(this, obj);
    };
  }
}
export function locateSite(tiles) {
  const el = document.querySelector(".map-canvas");
  let f = el[Object.keys(el).find((k) => k.startsWith("__reactFiber$"))];
  while (f && !window.siteMap) {
    for (let h = f.memoizedState; h; h = h.next) {
      const current = h.memoizedState?.current;
      if (
        typeof current?.getCanvas === "function" &&
        typeof current?.easeTo === "function" &&
        current.getContainer() === el
      ) {
        window.siteMap = current;
        break;
      }
    }
    f = f.return;
  }
  const m = window.siteMap;
  m.jumpTo({ center: [114.2775, 30.5572], zoom: 17.8, bearing: 20 });
  window.siteReady = () => {
    const group = window.siteScene
      ?.deref()
      ?.children.find((g) => g.children?.some((n) => n.userData.block));
    if (!group) return false;
    const b = m.getBounds(),
      center = m.getCenter();
    const distance = (t) =>
      ((t.anchor[0] - center.lng) * 0.86) ** 2 +
      (t.anchor[1] - center.lat) ** 2;
    const wanted = tiles
      .filter(
        ({ bounds: [w, s, e, n] }) =>
          w <= b.getEast() &&
          e >= b.getWest() &&
          s <= b.getNorth() &&
          n >= b.getSouth(),
      )
      .sort((a, b) => distance(a) - distance(b) || a.key.localeCompare(b.key))
      .slice(0, 4);
    return (
      !m.isMoving() &&
      wanted.length > 0 &&
      wanted.every((t) =>
        group.children.some(
          (n) => n.name.split("?")[0] === t.url + "-faces.glb",
        ),
      ) &&
      window.siteRenderer?.deref()?.info.render.triangles > 0
    );
  };
}
