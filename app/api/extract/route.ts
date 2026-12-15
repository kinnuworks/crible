import { handle, str } from "@/lib/api";
import { extractCandidates } from "@/lib/sweep";
import type { SourceHit } from "@/lib/types";
import { stripInjection } from "@/lib/injection";

export const maxDuration = 120;

// Names the products in one chunk of search results (up to 12, one model call).
export async function POST(req: Request) {
  return handle<{ hits: SourceHit[]; product: string }>(req, async (b, ledger, groqKey) => {
    const hits = (Array.isArray(b.hits) ? b.hits : []).slice(0, 12).map((h) => ({
      url: str(h.url, 500), title: stripInjection(str(h.title, 300)).text, snippet: stripInjection(str(h.snippet, 700)).text, via: h.via === "hn" ? "hn" as const : "web" as const,
    }));
    return { candidates: await extractCandidates(hits, str(b.product, 600), ledger, groqKey) };
  });
}
