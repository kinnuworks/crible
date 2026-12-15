// Back-test runner (evidence/EVAL_PLAN.md). For each category it runs Crible's pipeline exactly as the
// app does (same caps, same models) with Wikipedia and its mirrors excluded from search, then the
// baseline: the same free model asked once for a list. Raw runs go to evidence/runs/; score.py scores them.
// Usage: npx tsx --conditions=react-server scripts/backtest.ts --split build [--only survey] [--baseline-only]
import fs from "node:fs";
import "../tests/setup-env";
import { POOLS, callJSON, ledgerTotals, type Ledger } from "../lib/llm";
import { EVAL_EXCLUDED_DOMAINS, readPage, snippetPage } from "../lib/sources";
import { extractCandidates, gather, guessWebsites, planQueries, recallFromModel } from "../lib/sweep";
import { dedupeByDomain, pageNamesProduct } from "../lib/merge";
import { SCREEN_BATCH, screenBatch } from "../lib/screen";
import type { Candidate, Criterion } from "../lib/types";
import { MAX_CANDIDATES } from "../lib/limits";

type Cat = { slug: string; split: string; product: string; criteria: Criterion[]; baseline_prompt: string };
const arg = (k: string) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : undefined);
const split = arg("--split") ?? "build";
const only = arg("--only");
const cats: Cat[] = JSON.parse(fs.readFileSync("evidence/categories.json", "utf8")).categories
  .filter((c: Cat) => c.split === split && (!only || c.slug === only));

async function crible(c: Cat, ledger: Ledger) {
  const queries = await planQueries(c.product, [], ledger);
  const { hits, log } = await gather(queries, { excludeDomains: EVAL_EXCLUDED_DOMAINS });
  // same order as the app: model-memory leads first, then every chunk of search results
  let cands: Candidate[] = dedupeByDomain(await recallFromModel(c.product, ledger));
  for (let i = 0; i < hits.length; i += 12) cands = dedupeByDomain([...cands, ...(await extractCandidates(hits.slice(i, i + 12), c.product, ledger))]);
  await guessWebsites(cands, ledger);
  cands = dedupeByDomain(cands).filter((x) => x.url && !EVAL_EXCLUDED_DOMAINS.some((d) => x.domain.endsWith(d))).sort((a, b) => b.hits.length - a.hits.length).slice(0, MAX_CANDIDATES);
  for (let i = 0; i < cands.length; i += 5) {
    await Promise.all(cands.slice(i, i + 5).map(async (x) => {
      const p = await readPage(x.url);
      x.page = p.ok && pageNamesProduct(x.name, p.text) ? { ...p, kind: "site" } : snippetPage(x.name, x.hits.slice(0, 5));
    }));
  }
  const read = cands.filter((x) => x.page?.ok);
  const side = async (key: "screenA" | "screenB") => {
    for (let i = 0; i < read.length; i += SCREEN_BATCH) {
      const batch = read.slice(i, i + SCREEN_BATCH);
      try {
        const m = await screenBatch(key === "screenA" ? POOLS.screenA : POOLS.screenB, batch, c.criteria, c.product, ledger, key);
        for (const x of batch) x[key] = m.get(x.id);
      } catch (e) { log.push(`${key} batch ${i} failed: ${e instanceof Error ? e.message.slice(0, 160) : e}`); }
    }
  };
  await Promise.all([side("screenA"), side("screenB")]);
  return { queries, log, hits: hits.length, candidates: cands };
}

async function baseline(c: Cat, ledger: Ledger) {
  // the same first model as Crible's screen A, same temperature (0), one call
  const { data, ref } = await callJSON<{ products: string[] }>([POOLS.screenA[0]], [
    { role: "user", content: `${c.baseline_prompt}\nReturn JSON {"products": [string]}.` },
  ], { purpose: "baseline list", ledger, maxTokens: 4000 }); // room for its hidden reasoning plus 80 names
  return { model: ref.model, names: (data.products ?? []).map(String).slice(0, 80) };
}

(async () => {
  for (const c of cats) {
    const ledger: Ledger = { calls: [] };
    const t0 = Date.now();
    const out: Record<string, unknown> = { slug: c.slug, split: c.split, startedAt: new Date().toISOString() };
    out.baseline = await baseline(c, ledger);
    if (!process.argv.includes("--baseline-only")) out.crible = await crible(c, ledger);
    out.ledger = ledger.calls;
    out.totals = ledgerTotals(ledger);
    out.seconds = Math.round((Date.now() - t0) / 1000);
    const file = `evidence/runs/${c.slug}.json`;
    fs.writeFileSync(file, JSON.stringify(out, null, 1));
    console.log(`${c.slug}: ${out.seconds}s, ${JSON.stringify(out.totals)} -> ${file}`);
  }
})();
