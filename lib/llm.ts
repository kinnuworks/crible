// Free-tier model calls only. Every model here is open-weight and served on a
// free plan (Groq free tier, OpenRouter ":free" models on a key with a $0 credit
// limit). Each call is logged in the run's ledger so the AI Disclosure Statement
// and the on-screen budget come from real counts, not estimates.
import "server-only";

export type Provider = "groq" | "openrouter";
export type ModelRef = { provider: Provider; model: string; family: string; maxOut?: number; minGapMs?: number };
export type Msg = { role: "system" | "user" | "assistant"; content: string };
export type CallRecord = {
  provider: Provider; model: string; family: string; purpose: string;
  promptTokens: number; completionTokens: number; ms: number; ok: boolean; error?: string;
};
export type Ledger = { calls: CallRecord[] };

// Two screens must come from different model families, so their errors are less correlated.
export const POOLS: Record<"screenA" | "screenB" | "work", ModelRef[]> = {
  screenA: [
    { provider: "groq", model: "openai/gpt-oss-120b", family: "OpenAI gpt-oss" },
    { provider: "openrouter", model: "nvidia/nemotron-3.5-super-vl:free", family: "NVIDIA Nemotron" },
  ],
  screenB: [
    { provider: "groq", model: "qwen/qwen3.8-27b", family: "Alibaba Qwen", maxOut: 1000, minGapMs: 25_000 }, // its free tier caps output tokens per minute
    { provider: "openrouter", model: "google/gemma-4-31b-it:free", family: "Google Gemma" },
  ],
  work: [
    { provider: "groq", model: "openai/gpt-oss-20b", family: "OpenAI gpt-oss" },
    { provider: "groq", model: "openai/gpt-oss-120b", family: "OpenAI gpt-oss" },
    { provider: "openrouter", model: "z-ai/glm-5.3:free", family: "Zhipu GLM" },
  ],
};

const ENDPOINT: Record<Provider, string> = {
  groq: "https://api.groq.com/openai/v1/chat/completions",
  openrouter: "https://openrouter.ai/api/v1/chat/completions",
};

function keyFor(p: Provider, override?: string): string {
  if (p === "groq" && override) return override; // a judge's own free Groq key, never stored
  const k = p === "groq" ? process.env.GROQ_API_KEY : process.env.OPENROUTER_API_KEY;
  if (!k) throw new Error(`missing API key for ${p}`);
  return k;
}

export class QuotaError extends Error {
  constructor(msg: string, readonly retryAfterMs: number | null) { super(msg); }
}

function retryAfter(h: Headers): number | null {
  const ra = h.get("retry-after");
  if (ra && !isNaN(Number(ra))) return Number(ra) * 1000;
  return null;
}

function extractJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
  try { return JSON.parse(t); } catch { /* fall through */ }
  const start = t.indexOf("{"), end = t.lastIndexOf("}");
  if (start >= 0 && end > start) return JSON.parse(t.slice(start, end + 1));
  throw new Error("model did not return JSON");
}

async function callOnce(ref: ModelRef, messages: Msg[], maxTokens: number, groqKey?: string) {
  const body: Record<string, unknown> = { model: ref.model, messages, max_tokens: Math.min(maxTokens, ref.maxOut ?? maxTokens), temperature: 0 };
  if (ref.provider === "groq") body.response_format = { type: "json_object" };
  const res = await fetch(ENDPOINT[ref.provider], {
    method: "POST",
    headers: { Authorization: `Bearer ${keyFor(ref.provider, groqKey)}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  });
  if (res.status === 429 || res.status === 402) {
    throw new QuotaError(`${ref.provider} ${ref.model}: ${res.status} ${(await res.text()).slice(0, 200)}`, retryAfter(res.headers));
  }
  if (!res.ok) throw new Error(`${ref.provider} ${ref.model}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  const text: string = j.choices?.[0]?.message?.content ?? "";
  return { text, usage: { prompt: j.usage?.prompt_tokens ?? 0, completion: j.usage?.completion_tokens ?? 0 } };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Free tiers allow about 8,000 tokens a minute per model. Pacing requests inside that
// budget is cheaper than hitting the limit and waiting out a refusal.
const TPM_BUDGET = 7000;
const recent = new Map<string, { t: number; tokens: number }[]>();
const lastCall = new Map<string, number>();
async function pace(ref: ModelRef, estTokens: number) {
  if (ref.provider !== "groq") return;
  if (ref.minGapMs) {
    const wait = (lastCall.get(ref.model) ?? 0) + ref.minGapMs - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall.set(ref.model, Date.now());
  }
  for (;;) {
    const now = Date.now();
    const win = (recent.get(ref.model) ?? []).filter((x) => now - x.t < 60_000);
    recent.set(ref.model, win);
    const used = win.reduce((s, x) => s + x.tokens, 0);
    if (used + estTokens <= TPM_BUDGET || win.length === 0) { win.push({ t: now, tokens: estTokens }); return; }
    await sleep(Math.max(1000, 60_000 - (now - win[0].t) + 250));
  }
}
const estimate = (messages: Msg[], maxTokens: number) =>
  Math.ceil(messages.reduce((s, m) => s + m.content.length, 0) / 3.2) + Math.min(maxTokens, 1500);

/** Ask a pool for JSON. Tries each model in order; a short rate-limit wait is
 *  retried on the same model, a long one moves to the next model. Throws when
 *  the whole pool is out of free quota, so the run can pause and resume. */
export async function callJSON<T = unknown>(
  pool: ModelRef[], messages: Msg[], opts: { purpose: string; ledger: Ledger; maxTokens?: number; groqKey?: string },
): Promise<{ data: T; ref: ModelRef }> {
  const errors: string[] = [];
  for (const ref of pool) {
    for (let attempt = 0; attempt < 3; attempt++) {
      await pace(ref, estimate(messages, opts.maxTokens ?? 4000));
      const t0 = Date.now();
      try {
        const { text, usage } = await callOnce(ref, messages, opts.maxTokens ?? 4000, opts.groqKey);
        const data = extractJson(text) as T;
        opts.ledger.calls.push({ ...ref, purpose: opts.purpose, promptTokens: usage.prompt, completionTokens: usage.completion, ms: Date.now() - t0, ok: true });
        return { data, ref };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        opts.ledger.calls.push({ ...ref, purpose: opts.purpose, promptTokens: 0, completionTokens: 0, ms: Date.now() - t0, ok: false, error: msg.slice(0, 200) });
        errors.push(msg);
        if (e instanceof QuotaError) {
          const wait = e.retryAfterMs ?? 15_000;
          if (wait <= 20_000 && attempt < 2) { await sleep(wait); continue; }
          break; // long wait: try the next model in the pool
        }
        if (attempt < 1) continue; // one retry for a bad JSON or a transient error
        break;
      }
    }
  }
  throw new QuotaError(`all free models in the pool failed: ${errors.slice(-3).join(" | ")}`, null);
}

export function ledgerTotals(l: Ledger) {
  const ok = l.calls.filter((c) => c.ok);
  return {
    calls: ok.length,
    failedCalls: l.calls.length - ok.length,
    tokens: ok.reduce((s, c) => s + c.promptTokens + c.completionTokens, 0),
    models: [...new Set(ok.map((c) => `${c.provider}:${c.model}`))],
  };
}
