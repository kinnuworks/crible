import { handle, productFrom } from "@/lib/api";
import { POOLS, callJSON } from "@/lib/llm";

export const maxDuration = 60;

// Offers a starter set of inclusion criteria. The founder edits or replaces them before anything runs.
export async function POST(req: Request) {
  return handle<{ product: string }>(req, async (b, ledger, groqKey) => {
    const product = productFrom(b.product);
    const { data } = await callJSON<{ criteria: string[] }>(POOLS.work, [
      { role: "system", content: "A founder will screen possible competitors. Suggest 3 inclusion criteria a product must meet to count as a real competitor: one about the buyer, one about the job it does, one about it being a product available today. Each under 15 words, checkable from a product's own website. Return JSON {\"criteria\": [string]}." },
      { role: "user", content: product },
    ], { purpose: "suggest criteria", ledger, maxTokens: 600, groqKey });
    return { criteria: (data.criteria ?? []).slice(0, 5).map((c) => String(c).slice(0, 200)) };
  });
}
