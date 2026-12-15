// Calls the real free-tier APIs, no mocks. Costs 2 requests of each provider's free quota.
import { describe, expect, it } from "vitest";
import { POOLS, callJSON, ledgerTotals, type Ledger } from "../lib/llm";

describe("free model pools (live)", () => {
  it("screen A and screen B answer in JSON from different model families", async () => {
    const ledger: Ledger = { calls: [] };
    const msgs = [{ role: "user" as const, content: 'Return JSON {"ok": true, "n": 3}' }];
    const a = await callJSON<{ ok: boolean }>(POOLS.screenA, msgs, { purpose: "test", ledger, maxTokens: 200 });
    const b = await callJSON<{ ok: boolean }>(POOLS.screenB, msgs, { purpose: "test", ledger, maxTokens: 400 });
    expect(a.data.ok).toBe(true);
    expect(b.data.ok).toBe(true);
    expect(a.ref.family).not.toBe(b.ref.family);
    expect(ledgerTotals(ledger).calls).toBeGreaterThanOrEqual(2);
  });

  it("the Workers AI host serves gpt-oss-120b on its free allocation", async () => {
    const ledger: Ledger = { calls: [] };
    const msgs = [{ role: "user" as const, content: 'Return JSON {"ok": true}' }];
    const r = await callJSON<{ ok: boolean }>([{ provider: "cloudflare", model: "@cf/openai/gpt-oss-120b", family: "OpenAI gpt-oss", reasoning: "low" }], msgs, { purpose: "test", ledger, maxTokens: 300 });
    expect(r.data.ok).toBe(true);
    expect(r.ref.provider).toBe("cloudflare");
  });

  it("the Workers AI host serves the Qwen model for screen B", async () => {
    const ledger: Ledger = { calls: [] };
    const msgs = [{ role: "user" as const, content: 'Return JSON {"ok": true}' }];
    const r = await callJSON<{ ok: boolean }>([{ provider: "cloudflare", model: "@cf/qwen/qwen3.8-27b", family: "Alibaba Qwen" }], msgs, { purpose: "test", ledger, maxTokens: 300 });
    expect(r.data.ok).toBe(true);
  });
});
