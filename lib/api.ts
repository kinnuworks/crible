// Shared helpers for the stateless API routes. The server keeps nothing: the run lives in
// the founder's browser, and each route does one step and returns the model calls it made.
import "server-only";
import { QuotaError, type Ledger } from "./llm";

// Each request is charged for the work it asks for (search queries, pages to read), not as one hit,
// so a loop of large requests can't drain the free search and reader quotas shared by every visitor.
// The window lives in this server instance's memory.
const hits = new Map<string, { t: number; cost: number }[]>();
export const PER_IP_PER_MIN = 60;

/** The client's address; IPv6 clients are grouped by /64, the block one subscriber usually gets. */
export function clientKey(req: Request): string {
  const ip = (req.headers.get("x-forwarded-for") ?? "local").split(",")[0].trim().toLowerCase();
  if (!ip.includes(":")) return ip;
  const [head, tail = ""] = ip.split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const full = ip.includes("::") ? [...h, ...Array(8 - h.length - t.length).fill("0"), ...t] : h;
  return full.slice(0, 4).map((g) => parseInt(g || "0", 16).toString(16)).join(":") + "::/64";
}

export function limited(req: Request, cost = 1): boolean {
  const key = clientKey(req);
  const now = Date.now();
  const w = (hits.get(key) ?? []).filter((h) => now - h.t < 60_000);
  const used = w.reduce((n, h) => n + h.cost, 0);
  const refused = used + cost > PER_IP_PER_MIN;
  if (!refused) w.push({ t: now, cost });
  if (w.length) hits.set(key, w); else hits.delete(key);
  if (hits.size > 5000) for (const [k, v] of hits) if (v.every((h) => now - h.t >= 60_000)) hits.delete(k);
  return refused;
}

/** A judge or founder may bring their own free Groq key; it is used for this request only and never stored. */
export function groqKeyFrom(req: Request): string | undefined {
  const k = req.headers.get("x-groq-key")?.trim();
  return k && /^gsk_[A-Za-z0-9]{20,}$/.test(k) ? k : undefined;
}

export async function handle<T>(req: Request, work: (body: T, ledger: Ledger, groqKey?: string) => Promise<unknown>, cost?: (body: T) => number) {
  let body: T;
  try { body = (await req.json()) as T; } catch { return Response.json({ error: "Body must be JSON." }, { status: 400 }); }
  const units = Math.max(1, Math.ceil(cost?.(body) ?? 1));
  if (limited(req, units)) return Response.json({ error: "Too many requests from this address. Wait a minute.", quota: true }, { status: 429 });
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
