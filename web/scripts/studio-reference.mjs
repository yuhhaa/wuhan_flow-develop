import { chromium } from "@playwright/test";
import path from "node:path";
import os from "node:os";
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  for (const [name, url] of [
    ["artigine", "https://artigine.com/home"],
    ["linear", "https://linear.app/"],
  ]) {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    try {
      const res = await page.goto(url, {
        waitUntil: "domcontentloaded",
        timeout: 20000,
      });
      await page.waitForTimeout(1700);
      console.log(
        name,
        res?.status(),
        await page.title(),
        (await page.locator("body").innerText()).slice(0, 850),
      );
      const inspect = () =>
        page.evaluate(() => ({
          titles: [...document.querySelectorAll("h1,h2")]
            .slice(0, 6)
            .map((el) => [
              el.textContent.slice(0, 70),
              getComputedStyle(el).fontSize,
            ]),
          scroll: Math.round(scrollY),
        }));
      console.log(await inspect());
      await page.screenshot({
        path: path.join(os.tmpdir(), name + "-studio-ref.png"),
        timeout: 10000,
      });
      await page.mouse.wheel(0, 830);
      await page.waitForTimeout(650);
      console.log("scroll", await inspect());
      const a = page.locator("nav a:visible").first();
      if (await a.count()) {
        await a.hover({ timeout: 3000 });
        console.log(
          "hover",
          await a.innerText(),
          await a.evaluate((el) => getComputedStyle(el).transitionDuration),
        );
      }
    } catch (e) {
      console.log(name, String(e).slice(0, 420));
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
