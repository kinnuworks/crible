import { InputError, handle, objs, productFrom, str } from "@/lib/api";
import { POOLS } from "@/lib/llm";
import { SCREEN_BATCH, screenBatch } from "@/lib/screen";
import type { Candidate, Criterion } from "@/lib/types";

export const maxDuration = 300;

export async function POST(req: Request) {
  return handle<{ which: "A" | "B"; product: string; criteria: Criterion[]; candidates: Candidate[] }>(req, async (b, ledger, groqKey) => {
    const criteria = objs<Criterion>(b.criteria, 6).map((c) => ({ id: str(c.id, 10), text: str(c.text, 200) }));
    if (criteria.length === 0) throw new InputError("No criteria.");
    const cands = objs<Candidate>(b.candidates, SCREEN_BATCH).map((c) => ({
      ...c, id: str(c.id, 200), name: str(c.name, 120), url: str(c.url, 500),
      page: c.page && typeof c.page === "object" ? { ...c.page, text: str(c.page.text, 6000) } : undefined,
    })).filter((c) => c.page?.text);
    if (cands.length === 0) throw new InputError("No candidates with page text to screen.");
    const product = productFrom(b.product);
    const pool = b.which === "B" ? POOLS.screenB : POOLS.screenA;
    const m = await screenBatch(pool, cands, criteria, product, ledger, `screen ${b.which === "B" ? "B" : "A"}`, groqKey);
    return { screens: Object.fromEntries(m) };
  });
}
