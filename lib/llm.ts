// Free-tier model calls only. Every model here is open-weight and served on a
// free plan (Groq free tier, OpenRouter ":free" models on a key with a $0 credit
// limit, Cloudflare Workers AI's free daily allocation through our own small Worker). Each call is logged in the run's ledger so the AI Disclosure Statement
// and the on-screen budget come from real counts, not estimates.
import "server-only";
import { createHash } from "node:crypto";

export type Provider = "groq" | "openrouter" | "cloudflare";
export type ModelRef = { provider: Provider; model: string; family: string; maxOut?: number; minGapMs?: number; plainText?: boolean; reasoning?: "none" | "low" | "medium" | "high" };
export type Msg = { role: "system" | "user" | "assistant"; content: string };
export type CallRecord = {
  provider: Provider; model: string; family: string; purpose: string;
  promptTokens: number; completionTokens: number; ms: number; ok: boolean; error?: string;
};
export type Ledger = { calls: CallRecord[] };

// Two screens must come from different model families, so their errors are less correlated.
export const POOLS: Record<"screenA" | "screenB" | "work", ModelRef[]> = {
  screenA: [
    { provider: "groq", model: "openai/gpt-oss-120b", family: "OpenAI gpt-oss", reasoning: "low" },
    // Groq's free tier allows 200,000 tokens a day on 120b; the same model on Workers AI's free allocation comes next
    { provider: "cloudflare", model: "@cf/openai/gpt-oss-120b", family: "OpenAI gpt-oss", reasoning: "low" },
    { provider: "groq", model: "openai/gpt-oss-20b", family: "OpenAI gpt-oss", reasoning: "low" },
    { provider: "openrouter", model: "nvidia/nemotron-3.5-super-vl:free", family: "NVIDIA Nemotron" },
  ],
  screenB: [
    { provider: "groq", model: "qwen/qwen3.8-27b", family: "Alibaba Qwen", maxOut: 700, minGapMs: 15_000, reasoning: "none" }, // free tier: 1,000 output tokens a minute, counted from max_tokens up front
    // the same Qwen model on Workers AI's free allocation, when Groq's per-minute cap is busy
    { provider: "cloudflare", model: "@cf/qwen/qwen3.8-27b", family: "Alibaba Qwen" },
    { provider: "openrouter", model: "google/gemma-4-31b-it:free", family: "Google Gemma" },
    // more free families on OpenRouter, so screen B keeps going when both Qwen hosts are spent (all share OpenRouter's free daily cap)
    { provider: "openrouter", model: "meta/muse-ember-1.1:free", family: "Meta Muse" },
    { provider: "openrouter", model: "google/gemma-4-26b-a4b-it:free", family: "Google Gemma" },
    { provider: "openrouter", model: "z-ai/glm-5.3:free", family: "Zhipu GLM" },
  ],
  work: [
    { provider: "groq", model: "openai/gpt-oss-20b", family: "OpenAI gpt-oss", reasoning: "low" }, // listing names needs little reasoning; more cut the answer off
    { provider: "groq", model: "openai/gpt-oss-120b", family: "OpenAI gpt-oss" },
    { provider: "cloudflare", model: "@cf/openai/gpt-oss-20b", family: "OpenAI gpt-oss", reasoning: "low" },
    { provider: "openrouter", model: "z-ai/glm-5.3:free", family: "Zhipu GLM" },
  ],
};

const ENDPOINT: Record<Provider, string> = {
  groq: "https://api.groq.com/openai/v1/chat/completions",
  openrouter: "https://openrouter.ai/api/v1/chat/completions",
  cloudflare: `${process.env.CRIBLE_AI_URL}/v1/chat/completions`,
};

function keyFor(p: Provider, override?: string): string {
  if (p === "groq" && override) return override; // a judge's own free Groq key, never stored
  if (p === "cloudflare") {
    // our Worker accepts the SHA-256 of the server's Groq key, so it needs no secret of its own
    // the Worker's address is set per deployment (README, "Run it yourself"); without it this host is skipped
    if (!process.env.CRIBLE_AI_URL) throw new Error("CRIBLE_AI_URL is not set, so the Workers AI host is skipped");
    if (!process.env.GROQ_API_KEY) throw new Error("missing API key for cloudflare");
    return createHash("sha256").update(process.env.GROQ_API_KEY).digest("hex");
  }
  const k = p === "groq" ? process.env.GROQ_API_KEY : process.env.OPENROUTER_API_KEY;
  if (!k) throw new Error(`missing API key for ${p}`);
  return k;
}

/** Providers put account ids (Groq's org_...) in error text; they never reach a run or a log. */
export function scrubProviderIds(text: string): string {
  return text.replace(/\borg_[A-Za-z0-9]+/g, "org_…");
}

export class QuotaError extends Error {
  constructor(msg: string, readonly retryAfterMs: number | null) { super(msg); }
}

function retryAfter(h: Headers, body = ""): number | null {
  const ra = h.get("retry-after");
  if (ra && !isNaN(Number(ra))) return Number(ra) * 1000;
  const m = body.match(/try again in ([\d.]+)(ms|s)/); // Groq names the exact wait in the message
  if (m) return Number(m[1]) * (m[2] === "ms" ? 1 : 1000) + 300;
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
  if (ref.provider === "groq" && !ref.plainText) body.response_format = { type: "json_object" };
  if ((ref.provider === "groq" || ref.provider === "cloudflare") && ref.reasoning) body.reasoning_effort = ref.reasoning;
  if (ref.provider === "cloudflare" && !ref.plainText) body.response_format = { type: "json_object" };
  if (ref.provider === "openrouter") {
    // free reasoning models spend output tokens thinking before they answer; keep it short and leave room
    body.reasoning = { effort: "low" };
    body.max_tokens = Math.max(Number(body.max_tokens), 4000);
    body.response_format = { type: "json_object" };
  }
  const res = await fetch(ENDPOINT[ref.provider], {
    method: "POST",
    headers: { Authorization: `Bearer ${keyFor(ref.provider, groqKey)}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  });
  if (res.status === 429 || res.status === 402) {
    const text = await res.text();
    throw new QuotaError(`${ref.provider} ${ref.model}: ${res.status} ${scrubProviderIds(text).slice(0, 400)}`, retryAfter(res.headers, text));
  }
  if (ref.provider === "groq") learnLimits(ref.model, res.headers);
  if (res.status === 400 && ref.provider === "groq") {
    // Groq's JSON mode rejects output it can't validate but returns it as failed_generation;
    // often it is valid JSON with a stray character, which extractJson can still read.
    const err = await res.json().catch(() => null);
    const gen: string | undefined = err?.error?.failed_generation;
    if (gen) return { text: gen, usage: { prompt: 0, completion: 0 }, recovered: true };
    throw new Error(`${ref.provider} ${ref.model}: HTTP 400 ${scrubProviderIds(JSON.stringify(err)).slice(0, 200)}`);
  }
  if (!res.ok) throw new Error(`${ref.provider} ${ref.model}: HTTP ${res.status} ${scrubProviderIds(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  const text: string = j.choices?.[0]?.message?.content ?? "";
  return { text, usage: { prompt: j.usage?.prompt_tokens ?? 0, completion: j.usage?.completion_tokens ?? 0 }, recovered: false };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Free tiers allow about 8,000 tokens a minute per model. Groq reports what is left and when it
// refills in every response, so each request waits only as long as the provider says it must.
type Limits = { tokensLeft: number; refillAt: number };
const limits = new Map<string, Limits>();
const lastCall = new Map<string, number>();
const dur = (s: string | null): number => {
  if (!s) return 0;
  let ms = 0;
  for (const [, n, u] of s.matchAll(/([\d.]+)(ms|s|m|h)/g)) ms += Number(n) * ({ ms: 1, s: 1000, m: 60_000, h: 3_600_000 } as Record<string, number>)[u];
  return ms;
};
function learnLimits(model: string, h: Headers) {
  const left = h.get("x-ratelimit-remaining-tokens");
  if (left !== null) limits.set(model, { tokensLeft: Number(left), refillAt: Date.now() + dur(h.get("x-ratelimit-reset-tokens")) });
}
async function pace(ref: ModelRef, estTokens: number) {
  if (ref.provider !== "groq") return;
  if (ref.minGapMs) {
    const wait = (lastCall.get(ref.model) ?? 0) + ref.minGapMs - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall.set(ref.model, Date.now());
  }
  const l = limits.get(ref.model);
  if (l && l.tokensLeft < estTokens && l.refillAt > Date.now()) {
    // the bucket refills gradually; wait for the share this request needs, at most until a full refill
    const need = Math.min(1, (estTokens - l.tokensLeft) / 8000);
    await sleep(Math.min(l.refillAt - Date.now(), 60_000 * need) + 250);
  }
  if (l) l.tokensLeft -= estTokens; // claimed until the next response corrects it
}
const estimate = (messages: Msg[], maxTokens: number) =>
  Math.ceil(messages.reduce((s, m) => s + m.content.length, 0) / 3.6) + Math.min(maxTokens, 1200);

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
        const { text, usage, recovered } = await callOnce(ref, messages, opts.maxTokens ?? 4000, opts.groqKey);
        const data = extractJson(text) as T;
        opts.ledger.calls.push({ ...ref, purpose: recovered ? `${opts.purpose} (JSON recovered)` : opts.purpose, promptTokens: usage.prompt, completionTokens: usage.completion, ms: Date.now() - t0, ok: true });
        return { data, ref };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        opts.ledger.calls.push({ ...ref, purpose: opts.purpose, promptTokens: 0, completionTokens: 0, ms: Date.now() - t0, ok: false, error: msg.slice(0, 400) });
        errors.push(msg);
        if (e instanceof QuotaError) {
          const wait = e.retryAfterMs ?? 15_000;
          if (wait <= 30_000 && attempt < 2) { await sleep(wait); continue; }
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
