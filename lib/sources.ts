// Free sources only: Tavily's free plan (1,000 credits a month), the Hacker News
// Algolia API (no key) and Jina Reader (no key, 20 requests a minute).
import "server-only";
import type { Page, SourceHit } from "./types";

// Pages that copy Wikipedia are left out so the back-test can't read its own answer key.
export const EVAL_EXCLUDED_DOMAINS = ["wikipedia.org", "wikiwand.com", "wikiwand.net", "dbpedia.org", "everybodywiki.com"];

// Tavily's free plan is 1,000 searches a month for every visitor together, so one server instance
// stops at a daily share and the run carries on with Hacker News results.
export const WEB_SEARCHES_PER_DAY = 120;
const searches = { day: "", n: 0 };

export async function webSearch(query: string, opts: { max?: number; excludeDomains?: string[] } = {}): Promise<SourceHit[]> {
  const key = process.env.TAVILY_API_KEY;
  if (!key) throw new Error("missing TAVILY_API_KEY");
  const day = new Date().toISOString().slice(0, 10);
  if (searches.day !== day) { searches.day = day; searches.n = 0; }
  if (++searches.n > WEB_SEARCHES_PER_DAY) throw new Error(`today's ${WEB_SEARCHES_PER_DAY} web searches on this server are used; Hacker News results only`);
  const res = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, max_results: opts.max ?? 10, search_depth: "basic", exclude_domains: opts.excludeDomains ?? [] }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`web search HTTP ${res.status}`);
  const j = await res.json();
  return (j.results ?? []).map((r: { url: string; title: string; content: string }) => ({
    url: r.url, title: r.title ?? "", snippet: (r.content ?? "").slice(0, 700), via: "web" as const,
  }));
}

export async function hnSearch(query: string, max = 10): Promise<SourceHit[]> {
  const u = `https://hn.algolia.com/api/v1/search?tags=story&hitsPerPage=${max}&query=${encodeURIComponent(query)}`;
  const res = await fetch(u, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`HN search HTTP ${res.status}`);
  const j = await res.json();
  return (j.hits ?? [])
    .filter((h: { url?: string }) => h.url)
    .map((h: { url: string; title: string }) => ({ url: h.url, title: h.title ?? "", snippet: h.title ?? "", via: "hn" as const }));
}

/** The URL, normalised, if it is an ordinary public web address; null for local, private,
 *  link-local or internal hosts, IP literals, other schemes and URLs with credentials. */
export function safeUrl(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password) return null;
  const h = u.hostname.toLowerCase().replace(/\.+$/, ""); // "localhost." is localhost
  if (!h || !h.includes(".") || h.startsWith("[")) return null; // single labels (localhost) and IPv6 literals
  if (/^[\d.]+$/.test(h) || /^0x/i.test(h)) return null; // IPv4 literals in any form
  if (/\.(local|localhost|internal|lan|home|corp|intranet|test|invalid)$/.test(h)) return null;
  return u.toString();
}

/** Reads a page as plain text through Jina Reader. Never throws: a failed read is recorded. */
export async function readPage(url: string, maxChars = 6000): Promise<Page> {
  const fetchedAt = new Date().toISOString();
  try {
    const res = await fetch(`https://r.jina.ai/${url}`, {
      headers: { Accept: "text/plain", "X-Return-Format": "text", "X-Timeout": "20" },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) return { url, title: "", text: "", ok: false, error: `HTTP ${res.status}`, fetchedAt };
    const raw = await res.text();
    const title = raw.match(/^Title:\s*(.*)$/m)?.[1]?.trim() ?? "";
    const body = raw.replace(/^(Title|URL Source|Published Time|Warning):.*$/gm, "").replace(/^Markdown Content:\s*$/m, "");
    const text = body.replace(/\n{3,}/g, "\n\n").trim().slice(0, maxChars);
    if (text.length < 200) return { url, title, text, ok: false, error: "page too short or blocked", fetchedAt };
    return { url, title, text, ok: true, fetchedAt };
  } catch (e) {
    return { url, title: "", text: "", ok: false, error: e instanceof Error ? e.message : String(e), fetchedAt };
  }
}

/** Registrable-ish domain: strips www. and keeps the last two labels (three for co.uk-style). */
export function domainOf(url: string): string {
  try {
    const u = new URL(url);
    const h = u.hostname.toLowerCase().replace(/^www\./, "");
    // code hosts hold many products: an open-source project is identified by owner/repo
    if (h === "github.com" || h === "gitlab.com" || h === "codeberg.org") {
      const [owner, repo] = u.pathname.split("/").filter(Boolean);
      return owner && repo ? `${h}/${owner.toLowerCase()}/${repo.toLowerCase()}` : h;
    }
    const parts = h.split(".");
    const two = parts.slice(-2).join(".");
    return /^(co|com|org|net|ac|gov)\.[a-z]{2}$/.test(two) && parts.length > 2 ? parts.slice(-3).join(".") : two;
  } catch { return ""; }
}

/** When a product's own site can't be read (blocked, too short), its search-result snippets
 *  become the evidence instead, clearly marked as snippets so the founder knows. */
export function snippetPage(name: string, hits: { url: string; title: string; snippet: string }[]): Page {
  const text = hits.map((h) => `${h.title}\n${h.snippet}`).join("\n\n").slice(0, 6000);
  return { url: hits[0]?.url ?? "", title: `${name}: search snippets`, text, ok: text.length >= 120, kind: "snippets",
    error: text.length >= 120 ? undefined : "no readable page or snippets", fetchedAt: new Date().toISOString() };
}
