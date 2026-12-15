import { handle, str } from "@/lib/api";
import { planQueries } from "@/lib/sweep";

export const maxDuration = 60;

export async function POST(req: Request) {
  return handle<{ product: string; known: string[] }>(req, async (b, ledger, groqKey) => {
    const known = Array.isArray(b.known) ? b.known.map((k) => str(k, 80)).filter(Boolean).slice(0, 10) : [];
    return { queries: await planQueries(str(b.product, 600), known, ledger, groqKey) };
  });
}
