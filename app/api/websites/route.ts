import { InputError, handle, objs, str } from "@/lib/api";
import { guessWebsites } from "@/lib/sweep";
import type { Candidate } from "@/lib/types";

export const maxDuration = 60;

// Suggests official sites for up to 25 products the search results named without a link.
// A guess only counts once the page read from it names the product (see /api/read).
export async function POST(req: Request) {
  return handle<{ candidates: Candidate[] }>(req, async (b, ledger, groqKey) => {
    const cands = objs<Candidate>(b.candidates, 25).map((c) => ({ ...c, id: str(c.id, 200), name: str(c.name, 120), url: "", domain: "" }));
    if (!cands.some((c) => c.name)) throw new InputError("No product names to look up.");
    await guessWebsites(cands, ledger, groqKey);
    return { sites: cands.filter((c) => c.url).map((c) => ({ id: c.id, url: c.url, domain: c.domain })) };
  });
}
