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

const keyOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The founder's own list of known rivals, always kept as candidates. */
export function founderCandidates(known: string[]): Candidate[] {
  return known.map((k) => k.trim()).filter(Boolean).map((name) => ({
    id: keyOf(name), name, domain: "", url: "", fromFounder: true,
    hits: [{ url: "", title: "Named by you as a known rival", snippet: "", via: "founder" as const }],
  }));
}

/**
 * Orders candidates before the cap: the founder's rivals, then products both the model and the search
 * found, then model-memory leads and search-only products in turn (each by how many results cite it),
 * so a page of off-topic listicle results can't push out every on-topic lead.
 */
export function rankCandidates(cands: Candidate[], cap: number): Candidate[] {
  const has = (c: Candidate, v: string) => c.hits.some((h) => h.via === v);
  const byHits = (a: Candidate, b: Candidate) => b.hits.length - a.hits.length;
  const founder = cands.filter((c) => c.fromFounder);
  const rest = cands.filter((c) => !c.fromFounder);
  const both = rest.filter((c) => has(c, "model") && c.hits.some((h) => h.via !== "model")).sort(byHits);
  const modelOnly = rest.filter((c) => !both.includes(c) && has(c, "model")).sort(byHits);
  const webOnly = rest.filter((c) => !both.includes(c) && !has(c, "model")).sort(byHits);
  const mixed: Candidate[] = [];
  for (let i = 0; i < Math.max(modelOnly.length, webOnly.length); i++) {
    if (webOnly[i]) mixed.push(webOnly[i]);
    if (modelOnly[i]) mixed.push(modelOnly[i]);
  }
  return [...founder.sort(byHits), ...both, ...mixed].slice(0, cap);
}
