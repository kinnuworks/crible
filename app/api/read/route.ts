import { handle, str } from "@/lib/api";
import { readPage, safeUrl, snippetPage } from "@/lib/sources";
import { pageNamesProduct } from "@/lib/merge";
import { guardPage } from "@/lib/injection";
import type { SourceHit } from "@/lib/types";

export const maxDuration = 120;

export async function POST(req: Request) {
  return handle<{ items: { id: string; name: string; url: string; hits: SourceHit[] }[] }>(req, async (b) => {
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 6);
    const pages = await Promise.all(items.map(async (it) => {
      const url = safeUrl(str(it.url, 500));
      const p = url ? await readPage(url) : null;
      const name = str(it.name, 100);
      // a page that never names the product is probably the wrong site (a bad guess, a parked domain)
      const page = p?.ok && pageNamesProduct(name, p.text) ? { ...p, kind: "site" as const } : snippetPage(name, (it.hits ?? []).slice(0, 5));
      return { id: str(it.id, 200), page: guardPage(page) };
    }));
    return { pages };
  }, (b) => Math.min(6, Array.isArray(b.items) ? b.items.length : 1));
}

