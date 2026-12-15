// A small OpenAI-style chat endpoint in front of Workers AI's free allocation, so Crible can use
// open-weight models on a second free host. The shared secret is the SHA-256 of Crible's server-side Groq key, so no new secret has to be stored anywhere.
export interface Env { AI: Ai; SHARED_SECRET: string }

const MODELS = new Set(["@cf/openai/gpt-oss-120b", "@cf/openai/gpt-oss-20b", "@cf/qwen/qwen3.8-27b"]);

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method !== "POST" || new URL(req.url).pathname !== "/v1/chat/completions") return new Response("not found", { status: 404 });
    if (!env.SHARED_SECRET || req.headers.get("authorization") !== `Bearer ${env.SHARED_SECRET}`) return new Response("unauthorized", { status: 401 });
    const b = await req.json<Record<string, unknown>>().catch(() => null);
    if (!b || typeof b.model !== "string" || !MODELS.has(b.model) || !Array.isArray(b.messages)) return Response.json({ error: { message: "bad request" } }, { status: 400 });
    const input: Record<string, unknown> = { messages: b.messages, max_tokens: Math.min(Number(b.max_tokens) || 1024, 8000), temperature: b.temperature ?? 0 };
    if (b.reasoning_effort) input.reasoning = { effort: b.reasoning_effort };
    if (b.response_format) input.response_format = b.response_format;
    try {
      const out = await env.AI.run(b.model as keyof AiModels, input as never);
      return Response.json(out);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // the free allocation is used up: say so the way other hosts do, so the caller moves on
      const quota = /neuron|limit|quota|429|capacity/i.test(msg);
      return Response.json({ error: { message: msg.slice(0, 300) } }, { status: quota ? 429 : 502 });
    }
  },
};
