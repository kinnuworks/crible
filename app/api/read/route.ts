import { handle, objs, str } from "@/lib/api";
import { readPage, safeUrl, snippetPage } from "@/lib/sources";
import { pageNamesProduct } from "@/lib/merge";
import { guardPage } from "@/lib/injection";
import type { SourceHit } from "@/lib/types";

export const maxDuration = 120;

type Item = { id: string; name: string; url: string; hits: SourceHit[]; second?: string[] };

/** A second look: the first of up to three other pages on the product's own site that reads and
 *  names the product. Never another site, and never search snippets: those were the first look. */
async function secondPage(it: Item, first: string | null) {
  const host = first ? new URL(first).hostname.replace(/^www\./, "") : "";
  const urls = (Array.isArray(it.second) ? it.second : []).slice(0, 3).map((u) => safeUrl(str(u, 500)))
    .filter((u): u is string => !!u && !!host && (new URL(u).hostname.replace(/^www\./, "") === host || new URL(u).hostname.endsWith(`.${host}`)));
  const name = str(it.name, 100);
  for (const u of urls) {
    const p = await readPage(u);
    if (p.ok && pageNamesProduct(name, p.text)) return guardPage({ ...p, kind: "site" as const });
  }
  return { url: urls[0] ?? "", title: "", text: "", ok: false, kind: "site" as const, error: "no second page on the product's site could be read", fetchedAt: new Date().toISOString() };
}

export async function POST(req: Request) {
  return handle<{ items: Item[] }>(req, async (b) => {
    const items = objs<Item>(b.items, 6);
    const pages = await Promise.all(items.map(async (it) => {
      const url = safeUrl(str(it.url, 500));
      if (it.second !== undefined) return { id: str(it.id, 200), page: await secondPage(it, url) };
      const p = url ? await readPage(url) : null;
      const name = str(it.name, 100);
      // a page that never names the product is probably the wrong site (a bad guess, a parked domain)
      const page = p?.ok && pageNamesProduct(name, p.text) ? { ...p, kind: "site" as const } : snippetPage(name, objs<SourceHit>(it.hits, 5));
      return { id: str(it.id, 200), page: guardPage(page) };
    }));
    return { pages };
  }, (b) => Math.min(6, objs(b.items, 6).length || 1));
}

