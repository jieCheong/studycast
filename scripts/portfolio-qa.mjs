// Exercise only the built static assets, including the Vercel fallback. No API fixtures.
import { chromium, expect } from "@playwright/test";
import { readFile, mkdir } from "node:fs/promises";
const base = "http://127.0.0.1:4196";
const dir = "dist-ssr/portfolio";
const { rewrites } = JSON.parse(await readFile("vercel.json", "utf8"));
expect(rewrites).toContainEqual({
  source: "/(.*)",
  destination: "/index.html",
});
await mkdir("test-results", { recursive: true });
const browser = await chromium.launch({
  channel: process.env.QA_BROWSER || "chrome",
  args: ["--disable-background-networking"],
});
try {
  for (const width of [1366, 390, 820]) {
    const page = await browser.newPage({
      viewport: { width, height: width === 390 ? 844 : 920 },
      reducedMotion: width === 390 ? "reduce" : "no-preference",
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(9000);
    const errors = [];
    page.on("pageerror", (err) =>
      errors.push(err.name + " " + err.message.slice(0, 120)),
    );
    await page.addInitScript(() => {
      localStorage.setItem("authToken", "offline-sentinel");
      localStorage.setItem("authUser", '{"id":"test"}');
    });
    await page.route("**/*", async (route) => {
      const req = route.request(),
        url = new URL(req.url()),
        p = url.pathname;
      if (
        url.origin !== base ||
        p.startsWith("/api") ||
        req.method() !== "GET" ||
        req.headers().authorization
      ) {
        errors.push("Nonstatic request blocked");
        return route.abort();
      }
      const file = req.isNavigationRequest() ? rewrites[0].destination : p;
      if (!/^\/[\w/-]+\.(html|js|css|png|webp|svg|wav)$/.test(file)) {
        errors.push("Missing asset " + file);
        return route.abort();
      }
      const body = await readFile(dir + file);
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers().range ?? "");
      if (range && file.endsWith(".wav")) {
        const begin = Number(range[1]),
          end = Math.min(body.length - 1, Number(range[2] || body.length - 1));
        return route.fulfill({
          status: 206,
          contentType: "audio/wav",
          body: body.subarray(begin, end + 1),
          headers: {
            "Content-Range": "bytes " + begin + "-" + end + "/" + body.length,
            "Accept-Ranges": "bytes",
          },
        });
      }
      return route.fulfill({ path: dir + file });
    });
    const snap = async (name) => {
      await page.mouse.move(1, 1);
      await page.waitForTimeout(650);
      await page.screenshot({
        path: "test-results/portfolio-" + name + "-" + width + ".png",
      });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    };
    const button = (name) =>
      page.getByRole("button", { name, exact: typeof name === "string" });
    const tab = (name) =>
      page
        .getByRole("navigation")
        .getByRole("link", { name, exact: true })
        .click();
    try {
      await page.goto(base);
      const cta = page.locator("main").getByRole("link", { name: "Try Demo" });
      await cta.waitFor();
      await snap("home");
      await cta.click();
      await page.getByRole("heading", { name: "Sample tutor" }).waitFor();
      await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
      await snap("tutor");
      await button(/Are the Himalayas/).click();
      await page.getByText(/Indian and Eurasian/).waitFor();
      await page.getByText("Lesson excerpt").click();
      await button("Simulate collision").click();
      await button("Next step").click();
      await page.keyboard.press("Escape");
      await tab("Simulations");
      await button(/Sort the field/).click();
      await button("Play simulation").click();
      await button("Pause simulation").click();
      await button("Next step").click();
      await snap("simulation");
      await page.keyboard.press("Escape");
      await button(/million years/).click();
      await button("Next step").click();
      await page.keyboard.press("Escape");
      await tab("Practice");
      await button("Start practice").click();
      await page
        .locator(".choice")
        .filter({ hasText: "Plate tectonics" })
        .click();
      await button("Check answer").click();
      await page.getByText("Correct", { exact: true }).waitFor();
      await button("Analytics").click();
      await page.getByText("1 correct out of 1").waitFor();
      await expect(page.locator(".practiceStats small").first()).toHaveCSS(
        "display",
        "block",
      );
      await snap("practice");
      await tab("Graph");
      await page.locator(".graphEstimate").first().waitFor();
      await page.locator(".concept").filter({ hasText: "Himalayas" }).click();
      expect(
        await page
          .locator(".mapPlane > svg")
          .evaluate((el) => el.getBoundingClientRect().width),
      ).toBeGreaterThan(100);
      await snap("graph");
      await button("Ask tutor").click();
      await page.getByText(/Indian and Eurasian/).waitFor();
      await tab("Audio");
      await button("Play").click();
      await expect
        .poll(() => page.locator("audio").evaluate((a) => a.currentTime))
        .toBeGreaterThan(0.1);
      await button("Pause").click();
      await snap("audio");
      await page.reload();
      await button("Play").waitFor();
      for (const path of [
        "/auth",
        "/dashboard/courses/old",
        "/reset-password",
      ]) {
        await page.goto(base + path);
        await page
          .getByRole("heading", { name: "Account services are offline" })
          .waitFor();
      }
      await page.goto(base + "/demo?view=graph");
      await page.getByLabel("Search concepts").fill("uplift");
      expect(await page.evaluate(() => localStorage.getItem("authToken"))).toBe(
        "offline-sentinel",
      );
      expect(errors).toEqual([]);
      console.log(width, "passed, no API or external requests");
    } catch (error) {
      await page.screenshot({ path: "test-results/portfolio-failure.png" });
      console.log(errors);
      throw error;
    }
    await page.close();
  }
} finally {
  await browser.close();
}
