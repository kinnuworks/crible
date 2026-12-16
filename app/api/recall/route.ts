import { handle, productFrom } from "@/lib/api";
import { recallFromModel } from "@/lib/sweep";

export const maxDuration = 60;

// Products an AI model names from memory: leads only, checked like every other candidate.
export async function POST(req: Request) {
  return handle<{ product: string }>(req, async (b, ledger, groqKey) => ({ candidates: await recallFromModel(productFrom(b.product), ledger, groqKey) }));
}
