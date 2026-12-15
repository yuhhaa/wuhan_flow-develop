import { chromium } from "@playwright/test";
const b = await chromium.launch({
  channel: "msedge",
  headless: true,
  args: ["--enable-webgl", "--ignore-gpu-blocklist", "--use-angle=d3d11"],
});
try {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  await p.goto("http://127.0.0.1:5180/workspace?dataset=demo_wuhan_v1");
  await p.waitForTimeout(5000);
  await p.evaluate(() => {
    window.events = [];
    ["mousedown", "mousemove", "mouseup"].forEach((type) =>
      document.addEventListener(type, (e) => {
        window.events.push({
          type: e.type,
          x: e.clientX,
          y: e.clientY,
          button: e.button,
          buttons: e.buttons,
          target: e.target.className,
          prevented: e.defaultPrevented,
        });
      }),
    );
  });
  console.log(
    "before",
    await p.locator(".map-canvas").getAttribute("data-camera"),
  );
  await p.mouse.move(650, 400);
  await p.mouse.down({ button: "right" });
  await p.waitForTimeout(100);
  await p.mouse.move(850, 400, { steps: 20 });
  await p.waitForTimeout(200);
  await p.mouse.up({ button: "right" });
  await p.waitForTimeout(1000);
  console.log(
    "after right",
    await p.locator(".map-canvas").getAttribute("data-camera"),
  );
  console.log(await p.evaluate(() => window.events));
  await p.keyboard.down("Control");
  await p.mouse.move(600, 450);
  await p.mouse.down();
  await p.waitForTimeout(100);
  await p.mouse.move(820, 440, { steps: 15 });
  await p.waitForTimeout(200);
  await p.mouse.up();
  await p.keyboard.up("Control");
  await p.waitForTimeout(1000);
  console.log(
    "after ctrl",
    await p.locator(".map-canvas").getAttribute("data-camera"),
  );
} finally {
  await b.close();
}
