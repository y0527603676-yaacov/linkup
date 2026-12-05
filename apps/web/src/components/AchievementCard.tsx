"use client";
import { useEffect, useRef, useState } from "react";
import { trackShare } from "@/app/app/actions";

export type AchievementCopy = {
  title: string; lead: string; make: string; showAmount: string; amountPrivate: string;
  imgTitle: string; imgSub: string; imgEarned: string; imgCta: string; imgDisclose: string;
  share: string; download: string; wa: string; waText: string; waAmount: string;
};

/**
 * A creator's "first sale" achievement, as a 1080×1920 story image drawn in the browser.
 * Private by default: the amount appears only if the creator turns it on, and no store or customer is named.
 * When the link is a referral link, the image and the text say so (the creator may earn a reward).
 */
export function AchievementCard({ org, amount, link, referral, dir, copy }: {
  org: string; amount: string | null; link: string; referral: boolean; dir: "rtl" | "ltr"; copy: AchievementCopy;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [open, setOpen] = useState(false);
  const [withAmount, setWithAmount] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const shownAmount = withAmount && amount ? amount : null;
  const event = referral ? "referral_link_shared" : "creative_shared";
  const waText = copy.waText.replace("{amount}", shownAmount ? copy.waAmount.replace("{amount}", shownAmount) : "").replace("{link}", link) + (referral ? `\n(${copy.imgDisclose})` : "");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      const c = ref.current; if (!c) return;
      const x = c.getContext("2d")!; const W = 1080, H = 1920;
      await document.fonts?.ready;
      const g = x.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, "#16142b"); g.addColorStop(.5, "#4a32d6"); g.addColorStop(1, "#ff6b4a");
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      // soft confetti dots (deterministic)
      for (let i = 0; i < 46; i++) {
        // kept to the band above the title and to the side margins, so no dot crosses the text
        const side = i % 3 === 0, px = side ? (i % 2 ? 40 + (i * 13) % 70 : W - 40 - (i * 13) % 70) : (i * 223) % W;
        const py = side ? 200 + ((i * 397) % 1500) : 190 + ((i * 397) % 260), r = 6 + (i % 4) * 4;
        if (side && py > 680 && py < 940) continue;  // the title line runs almost edge to edge
        x.fillStyle = ["#ffd166", "#ffffff", "#8b74ff", "#3fd39c"][i % 4] + "cc";
        x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.fill();
      }
      x.direction = dir; x.textAlign = "center"; x.fillStyle = "#fff";
      x.font = "800 64px Rubik, sans-serif"; x.fillText("Duosell", W / 2, 150);
      x.font = "200px sans-serif"; x.fillText("🎉", W / 2, 620);
      const fit = (txt: string, weight: number, size: number, max: number) => {
        do { x.font = `${weight} ${size}px Rubik, sans-serif`; size -= 2; } while (x.measureText(txt).width > max && size > 20);
      };
      fit(copy.imgTitle, 800, 100, W - 160); x.fillText(copy.imgTitle, W / 2, 820);
      x.font = "500 48px Rubik, sans-serif"; x.fillStyle = "rgba(255,255,255,.9)"; x.fillText(copy.imgSub, W / 2, 910);
      let y = 1010;
      if (shownAmount) {
        x.fillStyle = "rgba(255,255,255,.85)"; x.font = "500 44px Rubik, sans-serif"; x.fillText(copy.imgEarned, W / 2, y + 40);
        x.fillStyle = "#fff"; x.font = "800 150px Rubik, sans-serif"; x.fillText(shownAmount, W / 2, y + 200); y += 260;
      }
      const by = Math.max(y + 60, 1380);
      x.fillStyle = "#fff"; x.beginPath(); x.roundRect(120, by, W - 240, 220, 110); x.fill();
      x.fillStyle = "#16142b"; fit(copy.imgCta, 700, 50, W - 340); x.fillText(copy.imgCta, W / 2, by + 92);
      const shortLink = link.replace(/^https?:\/\//, "");
      x.direction = "ltr"; fit(shortLink, 500, 38, W - 340); x.fillText(shortLink, W / 2, by + 160); x.direction = dir;
      if (referral) { x.fillStyle = "rgba(255,255,255,.88)"; x.font = "400 32px Rubik, sans-serif"; x.fillText(copy.imgDisclose, W / 2, H - 90); }
      c.toBlob((b) => { if (b && !cancelled) setUrl((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(b); }); }, "image/png");
    })();
    return () => { cancelled = true; };
  }, [open, shownAmount, link, referral, dir, copy.imgTitle, copy.imgSub, copy.imgEarned, copy.imgCta, copy.imgDisclose]);

  const share = async () => {
    if (!url) return;
    void trackShare(org, event).catch(() => undefined);
    const blob = await (await fetch(url)).blob();
    const file = new File([blob], "linkup-first-sale.png", { type: "image/png" });
    const text = waText;
    if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], text }); } catch { /* cancelled */ } }
    else { const a = document.createElement("a"); a.href = url; a.download = file.name; a.click(); }
  };

  return (
    <section className="card stack achievement">
      <div className="row" style={{ alignItems: "center", gap: 12 }}>
        <span aria-hidden style={{ fontSize: "1.8rem" }}>🏆</span>
        <div className="grow"><h2 style={{ margin: 0, fontSize: "1.1rem" }}>{copy.title}</h2><p className="small muted" style={{ margin: 0 }}>{copy.lead}</p></div>
        {!open && <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen(true)}>{copy.make}</button>}
      </div>
      {open && (
        <div className="stack" style={{ justifyItems: "center" }}>
          {amount && (
            <label className="row small" style={{ gap: 8, alignItems: "center" }}>
              <input type="checkbox" checked={withAmount} onChange={(e) => setWithAmount(e.target.checked)} /> {copy.showAmount}
            </label>
          )}
          {!withAmount && <p className="small muted" style={{ margin: 0 }}>{copy.amountPrivate}</p>}
          <canvas ref={ref} width={1080} height={1920} hidden />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {url ? <img className="story-preview" src={url} alt={copy.imgTitle} /> : <div className="story-preview" />}
          <div className="row" style={{ flexWrap: "wrap", justifyContent: "center" }}>
            <button type="button" className="btn btn-primary" onClick={share} disabled={!url}>{copy.share}</button>
            <a className="btn btn-wa" href={`https://wa.me/?text=${encodeURIComponent(waText)}`} target="_blank" rel="noopener"
               onClick={() => void trackShare(org, event).catch(() => undefined)}>{copy.wa}</a>
            {url && <a className="btn btn-ghost" href={url} download="linkup-first-sale.png" onClick={() => void trackShare(org, event).catch(() => undefined)}>{copy.download}</a>}
          </div>
        </div>
      )}
    </section>
  );
}
