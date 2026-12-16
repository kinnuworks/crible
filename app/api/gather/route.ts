import { InputError, handle, str } from "@/lib/api";
import { gather } from "@/lib/sweep";

export const maxDuration = 120;

export async function POST(req: Request) {
  // the planner writes at most 8 queries; each costs one web and one HN search
  const list = (b: { queries: string[] }) => (Array.isArray(b.queries) ? b.queries : []).map((q) => str(q, 200)).filter(Boolean).slice(0, 8);
  return handle<{ queries: string[] }>(req, async (b) => {
    if (list(b).length === 0) throw new InputError("No search queries.");
    return gather(list(b));
  }, (b) => list(b).length);
}
