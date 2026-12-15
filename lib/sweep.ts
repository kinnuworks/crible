// Stage 2 of the loop: find candidate products from free sources, then name and dedupe them.
import "server-only";
import { POOLS, callJSON, type Ledger } from "./llm";
import { domainOf, hnSearch, webSearch } from "./sources";
import type { Candidate, SourceHit } from "./types";

// Sites that list or review products but aren't products themselves.
const DIRECTORY_DOMAINS = new Set([
  "g2.com", "capterra.com", "getapp.com", "softwareadvice.com", "producthunt.com", "alternativeto.net", "reddit.com",
  "medium.com", "youtube.com", "linkedin.com", "twitter.com", "x.com", "facebook.com", "news.ycombinator.com",
  "github.com", "forbes.com", "techcrunch.com", "trustradius.com", "zapier.com", "gartner.com", "crunchbase.com",
  "wikipedia.org", "quora.com", "substack.com", "saasworthy.com", "slashdot.org", "sourceforge.net", "cbinsights.com",
]);

export async function planQueries(product: string, knownRivals: string[], ledger: Ledger, groqKey?: string): Promise<string[]> {
  const { data } = await callJSON<{ queries: string[] }>(POOLS.work, [
    { role: "system", content: "You write web search queries that find software products competing with a product, including small and new ones, alternatives, substitutes and open-source tools. Return JSON {\"queries\": [string]} with 6 to 8 distinct queries. No quotes, no site: operators." },
    { role: "user", content: `Product: ${product}\nRivals the founder already knows: ${knownRivals.join(", ") || "none"}` },
  ], { purpose: "plan queries", ledger, maxTokens: 800, groqKey });
  const qs = (data.queries ?? []).map((q) => String(q).trim()).filter(Boolean).slice(0, 8);
  for (const r of knownRivals.slice(0, 4)) qs.push(`${r} alternatives`);
  return [...new Set(qs)];
}

export async function gather(queries: string[], opts: { excludeDomains?: string[] } = {}): Promise<{ hits: SourceHit[]; log: string[] }> {
  const log: string[] = [];
  const hits: SourceHit[] = [];
  for (const q of queries) {
    try { const h = await webSearch(q, { max: 10, excludeDomains: opts.excludeDomains }); hits.push(...h); log.push(`web "${q}": ${h.length}`); }
    catch (e) { log.push(`web "${q}": failed (${e instanceof Error ? e.message : e})`); }
  }
  for (const q of queries.slice(0, 3)) {
    try { const h = await hnSearch(q, 8); hits.push(...h); log.push(`hn "${q}": ${h.length}`); }
    catch (e) { log.push(`hn "${q}": failed (${e instanceof Error ? e.message : e})`); }
  }
  const excluded = new Set(opts.excludeDomains ?? []);
  const seen = new Set<string>();
  const unique = hits.filter((h) => !excluded.has(domainOf(h.url)) && !seen.has(h.url) && seen.add(h.url));
  return { hits: unique, log };
}

type Extracted = { name: string; website?: string; hit: number };

/** Names every product the search results mention, with its website when the text gives one. */
export async function extractCandidates(hits: SourceHit[], product: string, ledger: Ledger, groqKey?: string): Promise<Candidate[]> {
  const found: Extracted[] = [];
  for (let i = 0; i < hits.length; i += 12) {
    const chunk = hits.slice(i, i + 12);
    const text = chunk.map((h, j) => `[${j}] ${h.title}\n${h.url}\n${h.snippet}`).join("\n\n");
    try {
      const { data } = await callJSON<{ products: { name: string; website?: string; result: number }[] }>(POOLS.work, [
        { role: "system", content: "From the search results, list every distinct software product or company that is named in the text and could compete with the given product. Use the name exactly as written. Give its website only if the result's URL is that product's own site or the text states it; otherwise leave website empty. Do not add products that are not named in the text. Return JSON {\"products\": [{\"name\": string, \"website\": string, \"result\": number}]}." },
        { role: "user", content: `Product being compared: ${product}\n\nResults:\n${text}` },
      ], { purpose: "extract candidates", ledger, maxTokens: 2500, groqKey });
      for (const p of data.products ?? []) {
        const idx = Number(p.result);
        if (!p.name || !(idx >= 0 && idx < chunk.length)) continue;
        // keep only names that really appear in the cited result
        const hay = `${chunk[idx].title} ${chunk[idx].snippet} ${chunk[idx].url}`.toLowerCase();
        if (!hay.includes(p.name.toLowerCase().split(/[\s.]/)[0])) continue;
        found.push({ name: p.name.trim(), website: p.website?.trim(), hit: i + idx });
      }
    } catch { /* one failed chunk loses its names; the run log records the failed call */ }
  }
  // a result whose own domain is a product homepage is itself a candidate
  for (const [k, h] of hits.entries()) {
    const d = domainOf(h.url);
    if (d && !DIRECTORY_DOMAINS.has(d) && /^https?:\/\/[^/]+\/?$/.test(h.url)) found.push({ name: h.title.split(/[|\-–:]/)[0].trim() || d, website: h.url, hit: k });
  }
  const byKey = new Map<string, Candidate>();
  for (const f of found) {
    const site = f.website && /^https?:\/\//.test(f.website) ? f.website : "";
    const dom = site ? domainOf(site) : "";
    const key = dom && !DIRECTORY_DOMAINS.has(dom) ? dom : f.name.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!key) continue;
    const existing = byKey.get(key);
    const hit = hits[f.hit];
    if (existing) { if (!existing.hits.some((h) => h.url === hit.url)) existing.hits.push(hit); continue; }
    byKey.set(key, { id: key, name: f.name, domain: dom && !DIRECTORY_DOMAINS.has(dom) ? dom : "", url: dom && !DIRECTORY_DOMAINS.has(dom) ? site : "", hits: [hit], fromFounder: false });
  }
  return [...byKey.values()];
}

/** For candidates with no known website, asks for the likely official site. The guess is only kept
 *  if the page then read from it names the product (checked in the read stage). */
export async function guessWebsites(cands: Candidate[], ledger: Ledger, groqKey?: string): Promise<void> {
  const missing = cands.filter((c) => !c.url);
  for (let i = 0; i < missing.length; i += 25) {
    const chunk = missing.slice(i, i + 25);
    try {
      const { data } = await callJSON<{ sites: { name: string; url: string }[] }>(POOLS.work, [
        { role: "system", content: "Give the official website URL of each named software product. If unsure, use an empty string. Return JSON {\"sites\": [{\"name\": string, \"url\": string}]}." },
        { role: "user", content: chunk.map((c) => c.name).join("\n") },
      ], { purpose: "guess websites", ledger, maxTokens: 1500, groqKey });
      for (const s of data.sites ?? []) {
        const c = chunk.find((x) => x.name.toLowerCase() === String(s.name).toLowerCase());
        if (c && /^https?:\/\//.test(s.url)) { c.url = s.url; c.domain = domainOf(s.url); }
      }
    } catch { /* candidates stay without a site and are listed as 'not read' */ }
  }
}

export { dedupeByDomain, founderCandidates } from "./merge";

const keyOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Products the model names from memory. Treated like any other lead: each one still has to be
 *  found on its own site and pass both screens with quotes before it counts. */
export async function recallFromModel(product: string, ledger: Ledger, groqKey?: string): Promise<Candidate[]> {
  // the larger model knows more products; these are leads only, each read and screened like any other
  const { data } = await callJSON<{ products: { name: string; website?: string }[] }>(POOLS.screenA, [
    { role: "system", content: "List software products and services that compete with the described product: direct competitors first, then close substitutes, including smaller, open-source and older products still available. Up to 60, with each one's official website if you know it. Return JSON {\"products\": [{\"name\": string, \"website\": string}]}." },
    { role: "user", content: product },
  ], { purpose: "names from model memory", ledger, maxTokens: 4000, groqKey });
  const out: Candidate[] = [];
  for (const p of data.products ?? []) {
    const name = String(p.name ?? "").trim().slice(0, 80);
    if (!name) continue;
    const site = typeof p.website === "string" && /^https?:\/\//.test(p.website) ? p.website : "";
    const dom = site ? domainOf(site) : "";
    out.push({ id: dom || keyOf(name), name, domain: dom, url: site, fromFounder: false,
      hits: [{ url: "", title: "Named by an AI model from memory (not yet checked)", snippet: "", via: "model" }] });
  }
  return out;
}


