// Pure helpers for combining candidate lists; used on the server and in the browser.
import type { Candidate } from "./types";

/** Merges candidates that share an id or a website domain (e.g. "Fireflies" and "Fireflies.ai"). */
export function dedupeByDomain(cands: Candidate[]): Candidate[] {
  const out = new Map<string, Candidate>();
  for (const c of cands) {
    const k = c.domain || c.id;
    const e = out.get(k);
    if (!e) { out.set(k, { ...c, id: k, hits: [...c.hits] }); continue; }
    for (const h of c.hits) if (!e.hits.some((x) => x.url === h.url)) e.hits.push(h);
    if (c.name.length < e.name.length) e.name = c.name;
    e.fromFounder ||= c.fromFounder;
    if (!e.url && c.url) { e.url = c.url; e.domain = c.domain; }
  }
  return [...out.values()];
}

/** True when a page plausibly belongs to the named product: its name (or the name's first word) appears in it. */
export function pageNamesProduct(name: string, text: string): boolean {
  const t = text.toLowerCase();
  const n = name.toLowerCase().trim();
  if (n && t.includes(n)) return true;
  const first = n.split(/[\s.]/)[0];
  return first.length >= 3 && t.includes(first);
}
