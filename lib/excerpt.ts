// Picks the parts of a page that bear on the founder's criteria, so a small free model
// sees the evidence instead of the first screen of cookie banners and menus.
import { stripMarkdown } from "./quotes";

const STOP = new Set("a an and are as at be by for from has have in is it its not of on or that the this to with your you we our can any".split(" "));
const BOILER = /cookie|consent|accept all|privacy policy|we use cookies|sign in|log in|subscribe|©|all rights reserved/i;

export function keywords(texts: string[]): string[] {
  const words = texts.join(" ").toLowerCase().match(/[a-z0-9][a-z0-9-]{2,}/g) ?? [];
  return [...new Set(words.filter((w) => !STOP.has(w)))];
}

/** The page's opening lines plus its lines that share the most words with the criteria, in page order. */
export function excerptFor(text: string, criteriaTexts: string[], budget = 1800, lead = 400): string {
  const lines = text.split(/\n+/).map((l) => stripMarkdown(l).replace(/\s+/g, " ").trim()).filter((l) => l.length > 25 && !BOILER.test(l));
  const kws = keywords(criteriaTexts);
  const scored = lines.map((l, i) => {
    const low = l.toLowerCase();
    return { i, l, s: kws.reduce((s, k) => s + (low.includes(k) ? 1 : 0), 0) };
  });
  const chosen = new Set<number>();
  let used = 0;
  for (const x of scored) { if (used >= lead) break; chosen.add(x.i); used += x.l.length; }
  for (const x of [...scored].filter((x) => x.s > 0).sort((a, b) => b.s - a.s)) {
    if (used + x.l.length > budget) continue;
    chosen.add(x.i); used += x.l.length;
  }
  return scored.filter((x) => chosen.has(x.i)).map((x) => x.l).join("\n");
}
