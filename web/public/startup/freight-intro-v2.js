// Original short-wheelbase tractor and tri-axle semitrailer, in metres.
// The mesh is a sampling surface only. No vehicle polygons are ever drawn.
(() => {
  "use strict";
  const total = 4450;
  // Keep the three transitions visible after a long load stall. The outer
  // nine-second deadline remains a hard limit even on a saturated device.
  const frameStep = (now, last) => Math.min(80, Math.max(0, now - last));
  const cut = (n) => Math.max(0, Math.min(1, n));
  const ease = (n) => {
    n = cut(n);
    return n * n * (3 - 2 * n);
  };
  const tau = Math.PI * 2;
  function makeTruck(rand) {
    const samples = [];
    let weight = 0;
    // Uniform barycentric sampling within each planar panel; choose a panel by
    // its area, with explicit importance weights for narrow rims and lamps.
    const add = (data, w) => {
      weight += w;
      samples.push({ ...data, end: weight });
    };
    const distance = (a, b) =>
      Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const edge = (a, b, ink = 6, group = 0) =>
      add({ a, b, ink, group }, distance(a, b) * 0.39);
    function panel(points, ink, group = 3, density = 1, trim = false) {
      const a = points[0];
      for (let j = 2; j < points.length; j++) {
        const b = points[j - 1],
          c = points[j];
        const x = b[0] - a[0],
          y = b[1] - a[1],
          z = b[2] - a[2],
          u = c[0] - a[0],
          v = c[1] - a[1],
          w = c[2] - a[2];
        add(
          { a, b, c, ink, group },
          0.5 *
            Math.hypot(y * w - z * v, z * u - x * w, x * v - y * u) *
            density,
        );
      }
      if (trim)
        for (let i = 0; i < points.length; i++)
          edge(points[i], points[(i + 1) % points.length]);
    }
    const side = (profile, z, ink, group = 2, density = 1, trim = false) =>
      panel(
        profile.map(([x, y]) => [x, y, z]),
        ink,
        group,
        density,
        trim,
      );
    const box = (x0, x1, y0, y1, z0, z1, ink, group = 2) => {
      side(
        [
          [x0, y0],
          [x1, y0],
          [x1, y1],
          [x0, y1],
        ],
        z1,
        ink,
        group,
      );
      panel(
        [
          [x0, y1, z1],
          [x1, y1, z1],
          [x1, y1, z0],
          [x0, y1, z0],
        ],
        ink + 1,
        group,
      );
      panel(
        [
          [x1, y0, z1],
          [x1, y0, z0],
          [x1, y1, z0],
          [x1, y1, z1],
        ],
        Math.max(1, ink - 1),
        group,
      );
    };
    // Cargo skin and upper return. Subtle pressed flutes are confined to the side.
    side(
      [
        [-8.6, 1.35],
        [3.15, 1.35],
        [3.15, 4.04],
        [-8.6, 4.04],
      ],
      1.27,
      3,
      3,
      1,
      true,
    );
    panel(
      [
        [-8.6, 4.04, 1.27],
        [3.15, 4.04, 1.27],
        [3.15, 4.04, -1.27],
        [-8.6, 4.04, -1.27],
      ],
      5,
      3,
      0.83,
      true,
    );
    panel(
      [
        [3.15, 1.35, 1.27],
        [3.15, 1.35, -1.27],
        [3.15, 4.04, -1.27],
        [3.15, 4.04, 1.27],
      ],
      2,
      3,
      0.85,
    );
    for (let x = -8.48; x < 3.1; x += 0.42) {
      side(
        [
          [x, 1.47],
          [x + 0.055, 1.47],
          [x + 0.055, 3.94],
          [x, 3.94],
        ],
        1.28,
        4,
        3,
        0.9,
      );
    }
    box(-8.6, 3.15, 1.24, 1.37, -1.26, 1.29, 5, 0);
    box(-8.2, 6.8, 0.83, 1.12, -0.76, 0.76, 2, 2);
    box(-3.9, 0.95, 0.48, 0.62, -0.88, 1.04, 4, 2);
    box(-3.9, 0.95, 0.73, 0.84, -0.88, 1.04, 3, 2);
    for (const x of [-3.65, -1.6, 0.6])
      box(x, x + 0.11, 0.47, 1.23, 0.89, 0.97, 2);
    box(2.98, 4.28, 0.49, 0.91, 0.58, 1.15, 4);
    // Sculpted COE cab. Independent lower panels leave an actual wheel well.
    const z = 1.21;
    side(
      [
        [4.75, 1.57],
        [7.3, 1.57],
        [7.36, 2.26],
        [4.78, 2.28],
      ],
      z,
      5,
      2,
      1.4,
      true,
    );
    side(
      [
        [4.76, 0.63],
        [5.38, 0.63],
        [5.62, 1.18],
        [5.96, 1.5],
        [4.76, 1.53],
      ],
      z,
      4,
    );
    side(
      [
        [6.56, 1.5],
        [6.85, 1.2],
        [7.02, 0.66],
        [7.36, 0.68],
        [7.34, 1.56],
      ],
      z,
      4,
    );
    side(
      [
        [4.8, 2.3],
        [5.18, 2.3],
        [5.19, 3.24],
        [4.84, 3.18],
      ],
      z,
      4,
    );
    side(
      [
        [5.25, 2.34],
        [7.26, 2.34],
        [6.84, 3.19],
        [5.25, 3.23],
      ],
      z,
      1,
      2,
      0.65,
      true,
    );
    side(
      [
        [5.29, 3.17],
        [6.66, 3.16],
        [6.74, 3.06],
        [5.33, 3.09],
      ],
      z + 0.006,
      4,
      2,
      2.1,
    );
    side(
      [
        [4.78, 3.27],
        [6.86, 3.24],
        [6.62, 3.57],
        [5.85, 3.83],
        [4.98, 3.91],
        [4.74, 3.72],
      ],
      z - 0.04,
      5,
      2,
      1.15,
      true,
    );
    const bands = [
      [4.78, 3.86, 1.13],
      [5.81, 3.83, 1.16],
      [6.62, 3.57, 1.17],
      [6.92, 3.23, 1.19],
      [7.32, 2.32, 1.2],
      [7.43, 2.15, 1.2],
      [7.46, 1.63, 1.2],
      [7.43, 1.17, 1.22],
      [7.49, 0.63, 1.17],
    ];
    for (let i = 1; i < bands.length; i++) {
      const [x0, y0, z0] = bands[i - 1],
        [x1, y1, z1] = bands[i];
      panel(
        [
          [x0, y0, z0],
          [x0, y0, -z0],
          [x1, y1, -z1],
          [x1, y1, z1],
        ],
        i === 4 ? 1 : i < 4 ? 6 : 4,
        2,
        i === 4 ? 0.5 : 1.25,
        true,
      );
    }
    // Windshield divider, glare band, radiator slats, step treads and mirrors.
    edge([6.94, 3.19, 0], [7.3, 2.36, 0], 3, 2);
    for (let j = 0; j < 5; j++) {
      const h = 1.22 + j * 0.15;
      panel(
        [
          [7.465, h, -0.82],
          [7.465, h, 0.82],
          [7.47, h + 0.045, 0.76],
          [7.47, h + 0.045, -0.76],
        ],
        6,
        2,
        2,
      );
    }
    for (const k of [-1, 1]) {
      const p = k * 0.98;
      panel(
        [
          [7.48, 1.08, p - 0.16],
          [7.48, 1.08, p + 0.16],
          [7.49, 1.2, p + 0.19],
          [7.49, 1.2, p - 0.19],
        ],
        8,
        2,
        14,
      );
      edge([7.49, 1.22, p - 0.17], [7.49, 1.22, p + 0.17], 8, 2);
    }
    box(6.7, 6.93, 2.35, 2.72, 1.37, 1.51, 5);
    edge([6.72, 2.66, 1.2], [6.78, 2.61, 1.48], 5, 2);
    edge([5.18, 1.59, z + 0.01], [5.18, 3.2, z + 0.01], 3, 2);
    box(5.27, 5.49, 2.08, 2.13, 1.2, 1.25, 2);
    for (const x of [4.75, 4.87])
      box(x, 5.37, 0.67 + (x - 4.75), 0.72 + (x - 4.75), 1.18, 1.29, 5);
    // Annuli sample by area. Separate sidewall, polished shoulder, rim and hub.
    const axles = [-7.12, -5.96, -4.8, 3.95, 6.2];
    for (const x of axles) {
      const wheelZ = x < 0 ? 1.25 : 1.24,
        r = 0.525;
      for (const [inner, outer, ink, boost] of [
        [0.69, 1, 1, 2],
        [0.94, 1, 5, 13],
        [0.55, 0.64, 6, 17],
        [0.24, 0.49, 2, 3],
        [0, 0.23, 5, 8],
      ]) {
        add(
          { wheel: x, r, inner, outer, z: wheelZ, ink, group: 1 },
          Math.PI * r * r * (outer * outer - inner * inner) * boost,
        );
      }
      for (let n = 0; n < 8; n++) {
        const a = (n * tau) / 8;
        add(
          { wheel: x, r, spoke: a, z: wheelZ + 0.022, ink: 6, group: 1 },
          0.11,
        );
      }
    }
    const point = new Float32Array(6);
    return function sample() {
      const seek = rand() * weight;
      let lo = 0,
        hi = samples.length - 1;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (samples[m].end < seek) lo = m + 1;
        else hi = m;
      }
      const s = samples[lo];
      point[3] = s.ink;
      point[4] = s.group;
      point[5] = s.wheel ?? 0;
      if (s.group === 1) {
        const angle =
          s.spoke === undefined ? rand() * tau : s.spoke + rand() * 0.17;
        const r =
          s.r *
          (s.spoke === undefined
            ? Math.sqrt(
                s.inner * s.inner +
                  rand() * (s.outer * s.outer - s.inner * s.inner),
              )
            : 0.28 + 0.27 * rand());
        point[0] = s.wheel + r * Math.cos(angle);
        point[1] = s.r + r * Math.sin(angle);
        point[2] = s.z;
        return point;
      }
      const u = rand(),
        v = rand(),
        a = s.a,
        b = s.b,
        c = s.c;
      const f = c ? Math.sqrt(u) * (1 - v) : u,
        h = c ? Math.sqrt(u) * v : 0;
      for (let k = 0; k < 3; k++)
        point[k] = a[k] + (b[k] - a[k]) * f + (c ? c[k] - a[k] : 0) * h;
      return point;
    };
  }

  // Both paths use the same particle simulation. The worker owns its frame clock
  // so module evaluation and map initialization cannot starve animation callbacks.
  if (typeof document === "undefined") {
    let renderer, raf, last, elapsed = 0, done = false;
    function tick(now) {
      if (last != null) elapsed += frameStep(now, last);
      last = now;
      renderer.draw(Math.min(total, elapsed));
      if (elapsed < total) raf = requestAnimationFrame(tick);
      else { done = true; self.postMessage("done"); }
    }
    self.onmessage = ({data}) => {
      if (data.canvas) renderer = makePainter(data.canvas, data.size);
      if (data.logo) renderer.setLogo(data.logo);
      if (data.size && !data.canvas) renderer.layout(data.size);
      if (data.visible !== undefined) {
        cancelAnimationFrame(raf);
        last = null;
        if (data.visible && !done) raf = requestAnimationFrame(tick);
      }
      if (done && (data.size || data.logo)) renderer.draw(total);
    };
    return;
  }
  const cover = document.querySelector("dialog#freight-intro[open]");
  const root = document.getElementById("root");
  if (!cover || !root) return;
  const introURL = document.currentScript.src;
  const events = new AbortController(),
    listener = { signal: events.signal };
  const wasInert = root.inert,
    requested = new URLSearchParams(location.search).get("dataset");
  root.inert = true;
  const style = document.createElement("style");
  style.textContent = `#freight-intro::backdrop{background:transparent}
    #freight-intro canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
    #freight-intro .identity{position:absolute;inset:0;display:grid;align-content:center;justify-items:center;gap:12px;font-family:"Segoe UI","Microsoft YaHei",sans-serif}
    #freight-intro [hidden]{display:none!important}
    #freight-intro .identity b{font-size:clamp(24px,4vw,46px);letter-spacing:.06em}
    #freight-intro .identity em{color:#b4791f;font-weight:600;font-style:normal}
    #freight-intro small,#freight-intro output{color:#56575c}
    #freight-intro output{position:absolute;bottom:11%;width:100%;text-align:center;font:14px "Microsoft YaHei",sans-serif}
    #freight-intro.leaving{opacity:0;transition:opacity 250ms ease-out}`;
  const still = document.createElement("div");
  still.className = "identity";
  still.hidden = true;
  still.innerHTML =
    '<img src="/favicon.svg?native=1" width="40" height="40" alt=""><b>WUHAN <em>FLOW</em></b><small>武汉城市货运与低碳决策</small>';
  const logo = still.querySelector("img"),
    status = document.createElement("output"),
    button = cover.querySelector("button");
  cover.append(style, still, status);
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let painter,
    ready = false,
    finished = false,
    ended = false,
    skipped = false,
    raf = 0,
    fade = 0,
    elapsed = 0,
    last = null;
  const observer = new MutationObserver(inspect);
  observer.observe(root, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["disabled"],
  });
  const timeout = setTimeout(() => close("timeout"), 9000);
  function close(reason) {
    if (ended) return;
    ended = true;
    cancelAnimationFrame(raf);
    clearTimeout(timeout);
    clearTimeout(fade);
    observer.disconnect();
    events.abort();
    button.onclick = null;
    cover.oncancel = null;
    painter?.dispose();
    painter = null;
    root.inert = wasInert;
    cover.close();
    cover.remove();
    if (reason === "skip")
      root.querySelector("nav a.active, nav a")?.focus({ preventScroll: true });
    performance.mark("wf-intro-exit-" + reason);
  }
  function settle() {
    if (!finished || !ready || ended || fade) return;
    if (skipped || motion.matches) {
      close(skipped ? "skip" : "ready");
      return;
    }
    cover.classList.add("leaving");
    fade = setTimeout(() => close("ready"), 255);
  }
  function inspect() {
    if (root.querySelector(".global-error")) {
      close("error");
      return;
    }
    if (ready) return;
    const isMap = ["/", "/workspace", "/workspace/"].includes(
      location.pathname,
    );
    const gated =
      requested &&
      new URLSearchParams(location.search).get("dataset") === requested &&
      root.querySelector(".dataset-gate a") &&
      root.querySelector(".dataset-gate h2")?.textContent !==
        "正在准备本地演示配置";
    ready = Boolean(
      isMap
        ? root.querySelector(
            '[aria-label="播放回放"]:not(:disabled),[aria-label="暂停回放"]:not(:disabled)',
          ) || gated
        : root.querySelector(
            "main:not([hidden]) button,main:not([hidden]) input,main:not([hidden]) a",
          ),
    );
    if (ready) {
      performance.mark("wf-intro-app-ready");
      clearTimeout(timeout);
      settle();
    }
  }
  function staticFrame() {
    cancelAnimationFrame(raf);
    painter?.dispose();
    painter = null;
    still.hidden = false;
    finished = true;
    settle();
  }
  function skip() {
    skipped = true;
    if (!ready) status.textContent = "正在准备工作台…";
    staticFrame();
  }
  cover.oncancel = (e) => {
    e.preventDefault();
    skip();
  };
  button.onclick = skip;
  window.addEventListener(
    "keydown",
    (e) => {
      e.stopImmediatePropagation();
      if (["Enter", " ", "Escape"].includes(e.key)) {
        e.preventDefault();
        skip();
      }
      if (e.key === "Tab") {
        e.preventDefault();
        button.focus({ preventScroll: true });
      }
    },
    { capture: true, signal: events.signal },
  );
  cover.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      e.stopPropagation();
    },
    { passive: false, signal: events.signal },
  );
  function frame(now) {
    if (finished || ended || document.hidden) return;
    if (last !== null) elapsed += frameStep(now, last);
    last = now;
    try {
      painter.draw(Math.min(total, elapsed));
    } catch {
      staticFrame();
      return;
    }
    if (elapsed >= total) {
      performance.mark("wf-intro-film-end");
      finished = true;
      if (!ready) status.textContent = "正在准备工作台…";
      settle();
    } else raf = requestAnimationFrame(frame);
  }
  function resume() {
    if (painter?.worker) {
      painter.worker.postMessage({visible: !document.hidden});
      return;
    }
    cancelAnimationFrame(raf);
    last = null;
    if (!document.hidden && !ended && !finished && painter)
      raf = requestAnimationFrame(frame);
  }
  document.addEventListener("visibilitychange", resume, listener);
  document.addEventListener(
    "freeze",
    () => {
      cancelAnimationFrame(raf);
      last = null;
    },
    listener,
  );
  document.addEventListener("resume", resume, listener);
  window.addEventListener("pagehide", () => close("navigation"), listener);
  motion.addEventListener(
    "change",
    () => {
      if (motion.matches) staticFrame();
    },
    listener,
  );
  performance.mark("wf-intro-open");
  inspect();
  if (ended) return;
  if (cover.dataset.skip) skip();
  else if (motion.matches) staticFrame();
  else {
    try {
      painter = threadedPainter() || makePainter();
      if (painter) resume();
      else staticFrame();
    } catch {
      staticFrame();
    }
  }
  cover.dataset.started = "1";

  function threadedPainter() {
    if (!window.Worker || !window.OffscreenCanvas ||
        !HTMLCanvasElement.prototype.transferControlToOffscreen) return null;
    const el = document.createElement("canvas");
    let worker;
    const size = () => [cover.clientWidth,cover.clientHeight,devicePixelRatio];
    const resize = () => worker.postMessage({size:size()});
    function sendLogo() {
      if (!logo.naturalWidth || !el.isConnected) return;
      const icon = new OffscreenCanvas(64,64);
      icon.getContext("2d").drawImage(logo,0,0,64,64);
      const bitmap = icon.transferToImageBitmap();
      worker.postMessage({logo:bitmap},[bitmap]);
    }
    function dispose() {
      window.removeEventListener("resize",resize);
      logo.removeEventListener("load",sendLogo);
      worker?.terminate();
      el.remove();
    }
    try {
      worker = new Worker(introURL);
      el.setAttribute("aria-hidden","true");
      cover.prepend(el);
      const canvas = el.transferControlToOffscreen();
      worker.onmessage = ({data}) => {
        if (data !== "done" || finished || ended) return;
        performance.mark("wf-intro-film-end");
        finished = true;
        if (!ready) status.textContent = "正在准备工作台…";
        settle();
      };
      worker.onerror = () => {
        if (ended || finished || painter?.worker !== worker) return;
        dispose();
        painter = makePainter();
        if (painter) resume(); else staticFrame();
      };
      worker.postMessage({canvas,size:size()},[canvas]);
      window.addEventListener("resize",resize,listener);
      if (logo.complete) sendLogo();
      else logo.addEventListener("load",sendLogo,{once:true,signal:events.signal});
      return {worker,dispose};
    } catch {
      dispose();
      return null;
    }
  }
  function makePainter(surface, dimensions) {
    const canvas = surface || document.createElement("canvas");
    if (!surface) {
      cover.prepend(canvas);
      canvas.setAttribute("aria-hidden","true");
    }
    let icon = surface ? null : logo;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      if (!surface) canvas.remove();
      return null;
    }
    const mark = surface ? new OffscreenCanvas(600,110) : document.createElement("canvas");
    mark.width = 600;
    mark.height = 110;
    const mg = mark.getContext("2d", { willReadFrequently: true });
    const low =
      (surface ? dimensions[0] : innerWidth) < 600 ||
      navigator.hardwareConcurrency <= 4 ||
      navigator.deviceMemory <= 4 ||
      navigator.connection?.saveData;
    const capacity = low ? 4200 : (surface ? dimensions[0] : innerWidth) < 1000 ? 7400 : 12500;
    const field = () => new Float32Array(capacity);
    const px = field(),
      py = field(),
      pz = field(),
      vx = field(),
      vy = field(),
      vz = field();
    const tx = field(),
      ty = field(),
      tz = field(),
      hub = field(),
      brandX = field(),
      brandY = field();
    const phase = field(),
      radius = field(),
      height = field(),
      speed = field(),
      delay = field(),
      size = field(),
      life = field(),
      opacity = field();
    const group = new Uint8Array(capacity),
      paint = new Uint8Array(capacity);
    let seed = 284769;
    function rand() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    const sample = makeTruck(rand);
    const releaseTimes = [0.72, 0.89, 1.03, 1.18];
    const order = new Uint16Array(capacity);
    let initialized = 0;
    // Add spatially representative cohorts into the same fixed arrays.
    function populate(end) {
      for (let i = initialized; i < end; i++) {
        const [x, y, z, ink, part, axis] = sample();
        tx[i] = x;
        ty[i] = y;
        tz[i] = z;
        hub[i] = axis;
        group[i] = i % 47 === 0 ? 4 : part;
        paint[i] = ink;
        radius[i] = 2 + rand() * 15;
        const strand = (i % 29) / 29;
        phase[i] =
          ((i % 4) * tau) / 4 +
          radius[i] * 0.115 +
          strand * 0.32 +
          (rand() - 0.5) * 0.11;
        height[i] = (strand - 0.5) * 1.1 + (rand() - 0.5) * 0.34;
        speed[i] = 0.67 + strand * 0.22;
        life[i] = 3.42 + rand() * 0.33;
        delay[i] = releaseTimes[part] + rand() * (part === 3 ? 0.61 : 0.32);
        size[i] = 0.65 + rand() * 0.72;
        opacity[i] = 0.39 + rand() * 0.6;
        px[i] = ((i * 73) % 997) / 997 * 26 - 13;
        py[i] = 1.82 + (i % 2 ? .55 : -.55) * Math.sin(px[i]*.48 + (i % 2 ? 1 : -1));
        pz[i] = Math.sin(phase[i] * 2 + 0.3) * 3;
      }
      let slot = initialized;
      for (let shade = 0; shade < pigments.length; shade++)
        for (let i = initialized; i < end; i++)
          if (paint[i] === shade) order[slot++] = i;
      initialized = end;
    }
    const pigments = [
      "#8d9295",
      "#777b80",
      "#565b61",
      "#41454b",
      "#262a31",
      "#1b1d24",
      "#101115",
      "#b4791f",
      "#da9323",
    ];
    let disposed = false,
      brandReady = false;
    function sampleBrand() {
      if (disposed) return;
      mg.clearRect(0, 0, 600, 110);
      mg.font = '650 61px "Segoe UI",sans-serif';
      const leftWidth = mg.measureText("WUHAN").width;
      mg.font = '600 61px "Segoe UI",sans-serif';
      const rightWidth = mg.measureText("FLOW").width;
      const left = (600 - 64 - 14 - leftWidth - 12 - rightWidth) / 2;
      if (icon?.width && (surface || icon.naturalWidth)) mg.drawImage(icon, left, 19, 62, 62);
      mg.fillStyle = "#111113";
      mg.font = '650 61px "Segoe UI",sans-serif';
      mg.fillText("WUHAN", left + 78, 73);
      mg.fillStyle = "#b4791f";
      mg.font = '600 61px "Segoe UI",sans-serif';
      mg.fillText("FLOW", left + 90 + leftWidth, 73);
      const rgba = mg.getImageData(0, 0, 600, 110).data,
        points = [];
      for (let j = 0; j < 600 * 110; j += 2)
        if (rgba[j * 4 + 3] > 130) points.push(j);
      for (let i = 0; i < capacity; i++) {
        const j = points[Math.floor(rand() * points.length)];
        brandX[i] = ((j % 600) - 300) / 47;
        brandY[i] = (Math.floor(j / 600) - 55) / 47;
      }
      brandReady = true;
    }
    // Keep the font rasterization and pixel readback off the map startup path.
    if (!surface && !logo.complete)
      logo.addEventListener(
        "load",
        () => {
          if (brandReady) sampleBrand();
        },
        { once: true, signal: events.signal },
      );
    let scale = 1,
      dpr = 1,
      cx = 0,
      cy = 0,
      sinYaw = 0,
      cosYaw = 1,
      sinTilt = 0,
      cosTilt = 1;
    let count,
      lastDraw = -100,
      slow = 0;
    function layout(size) {
      const w = surface ? size[0] : cover.clientWidth,
        h = surface ? size[1] : cover.clientHeight,
        portrait = h > w;
      dpr = Math.min((surface ? size[2] : devicePixelRatio) || 1, low ? 1 : 1.5);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      cx = canvas.width * (portrait ? 0.49 : 0.5);
      cy = canvas.height * (portrait ? 0.47 : 0.5);
      const angle = portrait ? 0.72 : 0.5,
        tilt = portrait ? 0.24 : 0.19;
      sinYaw = Math.sin(angle);
      cosYaw = Math.cos(angle);
      sinTilt = Math.sin(tilt);
      cosTilt = Math.cos(tilt);
      scale =
        Math.min(w / (portrait ? 16.2 : 21.4), h / (portrait ? 19 : 10.8)) *
        dpr;
      count = Math.min(capacity, w < 600 ? 4200 : w < 1000 ? 7400 : capacity);

      if (!surface) canvas.dataset.particles = String(count);
    }
    layout(dimensions);
    if (!surface) window.addEventListener("resize", layout, listener);
    // Coordinates are in the truck's world units, centred on the horizon.
    function riverFrame(t, drive) {
      const reveal = ease(t / .4), pull = ease((t - .85) / 1.15);
      const fade = 1 - ease((t - 2.62) / .77);
      if (!fade) return;
      const span = canvas.width / scale + 2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(scale, scale);
      const ink = "#455967", amber = "#b4791f";
      const hair = Math.max(.015, .9 * dpr / scale);
      ctx.lineCap = "round";
      function line(x,y,u,v) {ctx.moveTo(x,y);ctx.lineTo(u,v)}
      function disk(x,y,r,fill) {
        ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x,y,r,0,tau); ctx.fill();
      }
      const sunrise = ease(t / 1.65);
      const sunX = 3.5 - drive * .9, sunY = -.42 - 2.45 * sunrise;
      ctx.globalAlpha = reveal * fade;
      const halo = ctx.createRadialGradient(sunX,sunY,.35,sunX,sunY,3.2);
      halo.addColorStop(0,"#efb74d50");halo.addColorStop(1,"#efb74d00");
      disk(sunX,sunY,3.2,halo);
      disk(sunX,sunY,.64-.22*pull,"#f2bd5b");
      ctx.save();
      ctx.translate(-drive*1.35, .94 + 2.32*pull);
      ctx.scale(1-.15*pull,1-.15*pull);
      const light = reveal * fade * (1-.78*pull);
      // A distant bank and a stepped tower on the river bend.
      ctx.globalAlpha = light*.18;
      ctx.fillStyle=ink;
      for(let i=-52;i<=52;i++){
        const h=.12+.65*Math.pow(.5+.5*Math.sin(i*47.6),3);
        ctx.fillRect(i*.32,-h,.29,h);
      }
      ctx.globalAlpha=light*.65;
      ctx.beginPath();
      for(let i=0;i<5;i++){
        const y=-.65-i*.255, r=.66-i*.075;
        ctx.moveTo(-6-r,y-.04);
        ctx.quadraticCurveTo(-6,y+.16,-6+r,y-.04);
        ctx.lineTo(-6+r*.47,y-.16);ctx.lineTo(-6-r*.47,y-.16);ctx.fill();
        ctx.fillRect(-6-r*.45,y-.25,r*.9,.24);
      }
      ctx.strokeStyle=ink;ctx.lineWidth=hair*1.6;
      ctx.beginPath();line(-6,-1.85,-6,-2.21);ctx.stroke();
      // Cable fans, with a travelling pulse tracing the crossing.
      ctx.globalAlpha=light*.52;ctx.lineWidth=hair;
      ctx.beginPath();
      for(const pier of [-3.25,2.2]){
        for(let j=1;j<=10;j++){
          const y=-1.15-j*.16;
          line(pier,y,pier+j*.266,0);line(pier,y,pier-j*.266,0);
        }
      }
      ctx.stroke();
      ctx.globalAlpha=light;ctx.lineWidth=hair*3;
      ctx.beginPath();line(-span,0,span,0);
      for(const x of [-3.25,2.2])line(x,-2.92,x,.48);
      ctx.stroke();
      const pulse=-9+18*ease(t/1.7);
      ctx.strokeStyle=amber;ctx.beginPath();line(pulse-2,0,pulse,0);ctx.stroke();
      disk(pulse,0,.095,amber);
      ctx.restore();
      ctx.globalAlpha=fade*reveal*.22;ctx.lineWidth=hair;
      for(let i=0;i<7;i++){
        const y=2.85+i*.14+.25*Math.sin(t+i*.3);
        ctx.strokeStyle=i===2?amber:ink;
        ctx.beginPath();ctx.moveTo(-span,y);
        ctx.bezierCurveTo(-4,y-2+i*.28,4,y+1.7-i*.27,span,y-.9);ctx.stroke();
      }
      ctx.restore();
    }

    function draw(ms) {
      const delta = lastDraw < 0 ? 0 : (ms - lastDraw) / 1000,
        t = ms / 1000;
      lastDraw = ms;
      const incoming = ease(t / 0.55);
      const activeCount = Math.min(
        count,
        Math.floor(1000 + (count - 1000) * incoming),
      );
      if (activeCount > initialized) populate(activeCount);
      if (!brandReady && t >= 2.5) sampleBrand();
      if (delta > 0.045 && ++slow === 5) {
        count = Math.max(Math.floor(count * 0.67), Math.floor(count * 0.8));

        if (!surface) canvas.dataset.particles = String(count);
      }
      const drive = ease((t - 2.15) / 0.82);
      const wheelAngle = drive * 4.1,
        wc = Math.cos(wheelAngle),
        ws = Math.sin(wheelAngle);
      const film = ease(t / 0.35),
        letter = ease((t - 3.5) / 0.2),
        head = ease((t - 2.1) / 0.24);
      // Stable analytical critically damped spring, including long frames.
      const dt = Math.min(delta, 0.24),
        omega = t > 2.92 ? 23 : 17,
        decay = Math.exp(-omega * dt);
      const drift = (canvas.height > canvas.width ? .62 : 1) * (-1.08 + drive * 2.15);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      riverFrame(t, drive);
      let lastInk = "";
      const contraction = 1 - 0.27 * ease(t / 0.95);
      for (let j = 0; j < initialized && letter < 1; j++) {
        const i = order[j];
        if (i >= activeCount) continue;
        const part = group[i];
        const form = part === 4 ? 0 : ease((t - delay[i]) / 0.42);
        let x = tx[i],
          y = ty[i];
        if (part === 1) {
          const u = x - hub[i],
            v = y - 0.525;
          x = hub[i] + u * wc + v * ws;
          y = 0.525 - u * ws + v * wc;
        }
        const depth = x * sinYaw + tz[i] * cosYaw;
        const modelX = x * cosYaw - tz[i] * sinYaw + drift;
        const modelY = (2.05 - y) * cosTilt + depth * sinTilt;
        let gx = modelX,
          gy = modelY,
          gz = depth;
        if (form < 1) {
          const lane = i % 2 ? 1 : -1;
          const r = radius[i] * contraction;
          const stream = ((i * 73) % 997) / 997;
          const u = stream * 26 - 13 + t * (2.6 + speed[i]) * lane;
          const wave = Math.sin(u * .48 + t * 1.35 + lane);
          const rise = ease((t - .58) / .94);
          const spread = .12 + .92 * rise;
          const flowX = u + .24 * Math.sin(phase[i]+t);
          const flowY = 1.82 - rise * 1.8 + lane * .55 * wave +
            (height[i] + Math.sin(phase[i] + t) * r * .16) * spread;
          gx += (flowX-gx) * (1-form);
          gy += (flowY-gy) * (1-form);
          gz += (lane*wave*2-gz) * (1-form);
        }
        if (part === 4 && drive > 0) {
          gx += (-8 - (i % 29) * 0.16 - gx) * drive * 0.86;
          gy += (1.55 + (i % 7) * 0.04 - gy) * drive * 0.85;
        }
        const collect = ease((t - 2.72 - cut((tx[i]+9)/18) * .34) / .52);
        if (collect > 0) {
          const arc = Math.sin(Math.PI * collect) * (i % 2 ? 1 : -1);
          gx += (brandX[i] - gx) * collect + arc * (phase[i] / tau - 0.5) * 1.8;
          gy += (brandY[i] - gy) * collect - arc * (0.65 + speed[i]);
          gz *= 1 - collect;
        }
        const dx = px[i] - gx,
          dy = py[i] - gy,
          dz = pz[i] - gz;
        const ax = vx[i] + omega * dx,
          ay = vy[i] + omega * dy,
          az = vz[i] + omega * dz;
        px[i] = gx + (dx + ax * dt) * decay;
        py[i] = gy + (dy + ay * dt) * decay;
        pz[i] = gz + (dz + az * dt) * decay;
        vx[i] = (vx[i] - omega * ax * dt) * decay;
        vy[i] = (vy[i] - omega * ay * dt) * decay;
        vz[i] = (vz[i] - omega * az * dt) * decay;
        const perspective = 36 / (36 - pz[i]),
          x2 = cx + px[i] * perspective * scale,
          y2 = cy + py[i] * perspective * scale;
        const ink = paint[i],
          air = form < 0.5 || part === 4;
        const color =
          collect > 0.6
            ? brandX[i] > 1
              ? "#b4791f"
              : "#15171c"
            : air
              ? i % 4
                ? "#565c63"
                : "#b4791f"
              : pigments[ink === 8 && head < 0.4 ? 4 : ink];
        if (color !== lastInk) {
          ctx.fillStyle = color;
          lastInk = color;
        }
        const age = t - 0.16 * (1 - opacity[i]);
        const envelope = ease(age / 0.22) * ease((life[i] - age) / 0.22);
        ctx.globalAlpha =
          film *
          (0.24 + 0.76 * opacity[i]) *
          envelope *
          (air ? 0.65 : ink === 1 ? 0.54 : 1) *
          (1 - letter * 0.96);
        const dot =
          Math.max(
            0.66 * dpr,
            Math.min(
              2.65 * dpr,
              (0.02 * scale + 0.46 * dpr) * size[i] * perspective,
            ),
          ) *
          (ink === 8 ? 1 + head * 0.72 : part === 1 || part === 2 ? 1.12 : 1);
        ctx.fillRect(x2, y2, dot, dot);
        if (part === 4 && drive > 0.1 && collect < 0.2)
          ctx.fillRect(x2 - 5 * drive * dpr, y2, 5 * drive * dpr, 0.55 * dpr);
      }
      if (letter > 0 && brandReady) {
        ctx.globalAlpha = letter;
        const k = scale / 47;
        ctx.drawImage(mark, cx - 300 * k, cy - 55 * k, 600 * k, 110 * k);
        ctx.textAlign = "center";
        ctx.globalAlpha = ease((t-3.57)/.36);
        ctx.fillStyle = "#55565c";
        ctx.font =
          Math.max(12, Math.min(19, (scale / dpr) * 0.36)) * dpr +
          'px "Microsoft YaHei",sans-serif';
        ctx.fillText("武汉城市货运与低碳决策", cx, cy + (1.65+.22*(1-ctx.globalAlpha)) * scale);
      }
      ctx.globalAlpha = 1;
    }
    return {
      draw,layout,
      setLogo(bitmap) { icon = bitmap; if (brandReady) sampleBrand(); },
      dispose() {
        disposed = true;
        canvas.width = canvas.height = mark.width = mark.height = 0;
        if (!surface) canvas.remove();
      },
    };
  }
})();
