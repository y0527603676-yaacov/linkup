// בדיקה חיה של האתר הציבורי ב-duosell.app מתוך GitHub Actions: דפים, הפניות, קידום אורגני, מובייל ומיתוג.
// לא מתחבר לחשבון ולא משנה נתונים. צילומי מסך נשמרים כ-artifact.
import { chromium } from "playwright";
import fs from "node:fs";

const SITE = "https://duosell.app";
const out = []; const fail = (m) => out.push("FAIL " + m); const ok = (m) => out.push("ok   " + m);
fs.mkdirSync("shots", { recursive: true });

async function redirect(from, to) {
  const r = await fetch(from, { redirect: "manual" });
  const loc = r.headers.get("location") ?? "";
  (r.status >= 300 && r.status < 400 && loc.startsWith(to)) ? ok(`${from} -> ${r.status} ${loc}`) : fail(`${from} -> ${r.status} ${loc}`);
}
await redirect("https://linkup-tawny.vercel.app/stores?lang=en", "https://duosell.app/stores?lang=en");
await redirect("https://www.duosell.app/creators", "https://duosell.app/creators");
// קריאות API בכתובת הישנה לא מופנות (webhooks וחיבורי חנויות)
{ const r = await fetch("https://linkup-tawny.vercel.app/api/email/unsubscribe?t=x", { redirect: "manual" }); (r.status < 300 || r.status >= 400) ? ok(`old-domain API not redirected (${r.status})`) : fail(`old-domain API redirected (${r.status})`); }

for (const p of ["/robots.txt", "/sitemap.xml", "/manifest.webmanifest", "/downloads/duosell-for-woocommerce.zip"]) {
  const r = await fetch(SITE + p); const t = p.endsWith(".zip") ? "" : await r.text();
  if (r.status !== 200) { fail(`${p} ${r.status}`); continue; }
  if (/linkup-tawny/.test(t)) fail(`${p} mentions linkup-tawny`); else ok(`${p} 200`);
}

const pages = ["/", "/stores", "/creators", "/founding-partners", "/legal", "/contact", "/accessibility", "/developers", "/login"];
const browser = await chromium.launch();
for (const vp of [{ name: "mobile", width: 360, height: 780 }, { name: "desktop", width: 1280, height: 800 }]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, locale: "he-IL" });
  const page = await ctx.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  for (const lang of ["", "?lang=en"]) for (const p of pages) {
    const url = SITE + p + lang;
    const res = await page.goto(url, { waitUntil: "networkidle" }).catch((e) => null);
    const tag = `${vp.name} ${p}${lang}`;
    if (!res || res.status() !== 200) { fail(`${tag} status ${res?.status()}`); continue; }
    const info = await page.evaluate(() => ({
      canon: document.querySelector('link[rel=canonical]')?.href ?? "",
      title: document.title, h1: document.querySelectorAll("h1").length,
      ogImg: document.querySelector('meta[property="og:image"]')?.content ?? "",
      text: document.body.innerText,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      dir: document.documentElement.dir, lang: document.documentElement.lang,
    }));
    const probs = [];
    if (p !== "/login" && !info.canon.startsWith(SITE)) probs.push(`canonical=${info.canon || "none"}`);
    if (!info.ogImg.startsWith(SITE)) probs.push(`og:image=${info.ogImg || "none"}`);
    if (info.h1 !== 1) probs.push(`h1 count=${info.h1}`);
    if (/LINKUP|לינקאפ/.test(info.text.replace(/formerly LINKUP|בעבר LINKUP|לשעבר LINKUP/g, ""))) probs.push("visible LINKUP text");
    if (info.overflow > 1) probs.push(`horizontal overflow ${info.overflow}px`);
    if ((lang ? "ltr" : "rtl") !== info.dir) probs.push(`dir=${info.dir}`);
    if (errors.length) probs.push(`js errors: ${errors.splice(0).join(" | ").slice(0, 200)}`);
    probs.length ? fail(`${tag}: ${probs.join("; ")}`) : ok(tag);
    if (p === "/" || p === "/stores" || p === "/creators") await page.screenshot({ path: `shots/${vp.name}${p.replace(/\//g, "_") || "_home"}${lang ? "_en" : ""}.jpg`, quality: 70, fullPage: true, type: "jpeg" });
  }
  await ctx.close();
}
await browser.close();
console.log(out.join("\n"));
fs.writeFileSync("report.txt", out.join("\n"));
if (out.some((l) => l.startsWith("FAIL"))) process.exitCode = 1;
