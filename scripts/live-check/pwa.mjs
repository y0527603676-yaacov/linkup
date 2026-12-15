// בדיקת התקנה (PWA) של duosell.app: מה Chrome אומר על יכולת ההתקנה, ומה המניפסט מחזיר.
import { chromium, devices } from "playwright";
const b = await chromium.launch();
const ctx = await b.newContext({ ...devices["Pixel 7"] });
const page = await ctx.newPage();
const out = [];
for (const url of ["https://duosell.app/", "https://duosell.app/login"]) {
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(3000);
  const s = await ctx.newCDPSession(page);
  const inst = await s.send("Page.getInstallabilityErrors").catch((e) => ({ error: String(e) }));
  const man = await s.send("Page.getAppManifest").catch((e) => ({ error: String(e) }));
  const sw = await page.evaluate(async () => (navigator.serviceWorker ? (await navigator.serviceWorker.getRegistrations()).map((r) => r.scope) : "no-sw-api"));
  out.push({ url, installabilityErrors: inst, manifestUrl: man.url, manifestErrors: man.errors, manifestLen: man.data?.length, sw });
}
for (const p of ["/manifest.webmanifest", "/icons/icon-192.png?v=2", "/icons/icon-512.png?v=2", "/icons/maskable-512.png?v=2", "/sw.js"]) {
  const r = await ctx.request.get("https://duosell.app" + p, { maxRedirects: 0 });
  out.push({ path: p, status: r.status(), type: r.headers()["content-type"], location: r.headers()["location"] });
}
console.log(JSON.stringify(out, null, 2));
await b.close();
