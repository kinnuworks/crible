// Runs the whole loop once from the command line (no founder step) and saves it to a JSON file.
// Usage: npx tsx --conditions=react-server scripts/try-run.ts <out.json>
import fs from "node:fs";
import "../tests/setup-env";
import { POOLS, ledgerTotals, type Ledger } from "../lib/llm";
import { dedupeByDomain, extractCandidates, gather, guessWebsites, planQueries } from "../lib/sweep";
import { readPage, snippetPage } from "../lib/sources";
import { SCREEN_BATCH, screenBatch } from "../lib/screen";
import type { Candidate, Criterion } from "../lib/types";

const product = process.env.PRODUCT ?? "An AI note-taker for B2B sales calls that fills in CRM fields (HubSpot, Salesforce) automatically after each call";
const known = (process.env.KNOWN ?? "Gong").split(",").map((s) => s.trim()).filter(Boolean);
const criteria: Criterion[] = [
  { id: "c1", text: "Same buyer: sold to sales teams or sales leaders at B2B companies" },
  { id: "c2", text: "Same job: records or transcribes sales calls and writes the results into a CRM" },
  { id: "c3", text: "Is a product you can sign up for or buy today (not a blog, list or agency)" },
];
const limit = Number(process.env.LIMIT ?? 30);

(async () => {
  const ledger: Ledger = { calls: [] };
  const t0 = Date.now();
  let queries: string[] = [], log: string[] = [], cands: Candidate[] = [];
  if (process.env.REUSE) {
    const prev = JSON.parse(fs.readFileSync(process.env.REUSE, "utf8"));
    queries = prev.queries; log = prev.log;
    cands = dedupeByDomain(prev.cands.filter((c: Candidate) => c.page).map((c: Candidate) => ({ ...c, page: c.page!.ok ? c.page : snippetPage(c.name, c.hits), screenA: undefined, screenB: undefined })));
  } else {
    queries = await planQueries(product, known, ledger);
    const g = await gather(queries); log = g.log;
    cands = await extractCandidates(g.hits, product, ledger);
    await guessWebsites(cands, ledger);
    cands = dedupeByDomain(cands);
    console.log(`queries ${queries.length}, hits ${g.hits.length}, candidates ${cands.length}, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
    cands = cands.filter((c) => c.url).slice(0, limit);
    for (let i = 0; i < cands.length; i += 5) {
      await Promise.all(cands.slice(i, i + 5).map(async (c) => { const p = await readPage(c.url); c.page = p.ok ? { ...p, kind: "site" } : snippetPage(c.name, c.hits); }));
    }
  }
  const read = cands.filter((c) => c.page?.ok);
  console.log(`read ${read.length}/${cands.length}, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  const runPool = async (pool: typeof POOLS.screenA, key: "screenA" | "screenB") => {
    for (let i = 0; i < read.length; i += SCREEN_BATCH) {
      const batch = read.slice(i, i + SCREEN_BATCH);
      try {
        const m = await screenBatch(pool, batch, criteria, product, ledger, key);
        process.stdout.write(`${key}:${i} `);
        for (const c of batch) c[key] = m.get(c.id);
      } catch (e) { console.log(key, "batch failed", e instanceof Error ? e.message.slice(0, 120) : e); }
    }
  };
  await Promise.all([runPool(POOLS.screenA, "screenA"), runPool(POOLS.screenB, "screenB")]);
  const dec = (k: "screenA" | "screenB") => read.reduce((m, c) => { const d = c[k]?.decision ?? "none"; m[d] = (m[d] ?? 0) + 1; return m; }, {} as Record<string, number>);
  const both = read.filter((c) => c.screenA && c.screenB);
  const agree = both.filter((c) => c.screenA!.decision === c.screenB!.decision).length;
  const js = read.flatMap((c) => [...(c.screenA?.judgements ?? []), ...(c.screenB?.judgements ?? [])]);
  console.log("A", dec("screenA"), "B", dec("screenB"), `decision agreement ${agree}/${both.length}`);
  console.log(`judgements ${js.length}, with verified quote ${js.filter((j) => j.quoteOk).length}, unclear ${js.filter((j) => j.answer === "unclear").length}`);
  console.log("included by both:", both.filter((c) => c.screenA!.decision === "include" && c.screenB!.decision === "include").map((c) => c.name).join(", "));
  console.log("totals", ledgerTotals(ledger), `${((Date.now() - t0) / 1000).toFixed(0)}s`);
  fs.writeFileSync(process.argv[2] ?? ".kit/proto/run.json", JSON.stringify({ product, known, criteria, queries, log, cands, ledger }, null, 1));
})();
