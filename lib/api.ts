// Shared helpers for the stateless API routes. The server keeps nothing: the run lives in
// the founder's browser, and each route does one step and returns the model calls it made.
import "server-only";
import { QuotaError, type Ledger } from "./llm";

const hits = new Map<string, number[]>();
const PER_IP_PER_MIN = 40;

export function limited(req: Request): boolean {
  const ip = (req.headers.get("x-forwarded-for") ?? "local").split(",")[0].trim();
  const now = Date.now();
  const w = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  w.push(now);
  hits.set(ip, w);
  return w.length > PER_IP_PER_MIN;
}

/** A judge or founder may bring their own free Groq key; it is used for this request only and never stored. */
export function groqKeyFrom(req: Request): string | undefined {
  const k = req.headers.get("x-groq-key")?.trim();
  return k && /^gsk_[A-Za-z0-9]{20,}$/.test(k) ? k : undefined;
}

export async function handle<T>(req: Request, work: (body: T, ledger: Ledger, groqKey?: string) => Promise<unknown>) {
  if (limited(req)) return Response.json({ error: "Too many requests from this address. Wait a minute." }, { status: 429 });
  let body: T;
  try { body = (await req.json()) as T; } catch { return Response.json({ error: "Body must be JSON." }, { status: 400 }); }
  const ledger: Ledger = { calls: [] };
  try {
    const result = await work(body, ledger, groqKeyFrom(req));
    return Response.json({ result, calls: ledger.calls });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const quota = e instanceof QuotaError;
    console.warn(`[${new URL(req.url).pathname}] ${quota ? "quota" : "error"}: ${msg.slice(0, 600)}`);
    return Response.json(
      { error: quota ? "The free model quota is used up for now. Wait a few minutes, or add your own free Groq key." : msg.slice(0, 300), quota, calls: ledger.calls },
      { status: quota ? 503 : 500 },
    );
  }
}

export const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
