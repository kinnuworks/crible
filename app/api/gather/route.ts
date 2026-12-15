import { handle, str } from "@/lib/api";
import { gather } from "@/lib/sweep";

export const maxDuration = 120;

export async function POST(req: Request) {
  return handle<{ queries: string[] }>(req, async (b) => {
    const queries = (Array.isArray(b.queries) ? b.queries : []).map((q) => str(q, 200)).filter(Boolean).slice(0, 12);
    return gather(queries);
  });
}
