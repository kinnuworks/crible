// Back-test runner (evidence/EVAL_PLAN.md). For each category it runs Crible's pipeline exactly as the
// app does (same caps, same models) with Wikipedia and its mirrors excluded from search, then the
// baseline: the same free model asked once for a list. Raw runs go to evidence/runs/; score.py scores them.
// Usage: npx tsx --conditions=react-server scripts/backtest.ts --split build [--only survey] [--baseline-only]
import fs from "node:fs";
import "../tests/setup-env";
import { POOLS, callJSON, ledgerTotals, type Ledger } from "../lib/llm";
import { EVAL_EXCLUDED_DOMAINS, readPage, snippetPage } from "../lib/sources";
import { guardPage } from "../lib/injection";
import { extractCandidates, gather, guessWebsites, planQueries, recallFromModel } from "../lib/sweep";
import { dedupeByDomain, pageNamesProduct, rankCandidates } from "../lib/merge";
import { SCREEN_BATCH, screenBatch } from "../lib/screen";
import type { Candidate, Criterion } from "../lib/types";
import { MAX_CANDIDATES } from "../lib/limits";

type Cat = { slug: string; split: string; product: string; criteria: Criterion[]; baseline_prompt: string };
const arg = (k: string) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : undefined);
const split = arg("--split") ?? "build";
const only = arg("--only");
const cats: Cat[] = JSON.parse(fs.readFileSync("evidence/categories.json", "utf8")).categories
  .filter((c: Cat) => c.split === split && (!only || c.slug === only));

// gpt-oss-120b on Groq: the same model for screen A and the baseline. Workers AI's small daily allocation is
// left to the live app (16 Dec: the back-test used it up within minutes of each reset).
const SAME_MODEL = POOLS.screenA.filter((m) => /gpt-oss-120b/.test(m.model) && m.provider === "groq");
// Qwen3.8-27B on Groq: its free tier allows 100 requests a day
const SAME_QWEN = POOLS.screenB.filter((m) => /qwen3\.8-27b/.test(m.model) && m.provider === "groq");

async function crible(c: Cat, ledger: Ledger) {
  const queries = await planQueries(c.product, [], ledger);
  const { hits, log } = await gather(queries, { excludeDomains: EVAL_EXCLUDED_DOMAINS });
  // same order as the app: model-memory leads first, then every chunk of search results
  let cands: Candidate[] = dedupeByDomain(await recallFromModel(c.product, ledger));
  for (let i = 0; i < hits.length; i += 12) cands = dedupeByDomain([...cands, ...(await extractCandidates(hits.slice(i, i + 12), c.product, ledger))]);
  await guessWebsites(cands, ledger);
  cands = dedupeByDomain(cands).filter((x) => x.url && !EVAL_EXCLUDED_DOMAINS.some((d) => x.domain.endsWith(d)));
  cands = rankCandidates(cands, MAX_CANDIDATES); // same ranking as the app
  for (let i = 0; i < cands.length; i += 5) {
    await Promise.all(cands.slice(i, i + 5).map(async (x) => {
      const p = await readPage(x.url);
      x.page = guardPage(p.ok && pageNamesProduct(x.name, p.text) ? { ...p, kind: "site" as const } : snippetPage(x.name, x.hits.slice(0, 5)));
    }));
  }
  const read = cands.filter((x) => x.page?.ok);
  console.log(`${c.slug}: ${hits.length} hits, ${cands.length} candidates, ${read.length} read; screening`);
  // EVAL_PLAN.md: screen A and the baseline use the same model, so screen A is pinned to it here
  // (the app falls back to other free models; the back-test waits for quota instead).
  const pools = { screenA: SAME_MODEL, screenB: SAME_QWEN };
  const side = async (key: "screenA" | "screenB") => {
    for (let i = 0; i < read.length; i += SCREEN_BATCH) {
      const batch = read.slice(i, i + SCREEN_BATCH);
      for (let tries = 0; ; tries++) {
        try {
          const m = await screenBatch(pools[key], batch, c.criteria, c.product, ledger, key);
          for (const x of batch) x[key] = m.get(x.id);
          break;
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          console.log(`${c.slug} ${key} batch ${i}/${read.length} try ${tries + 1}: ${msg.slice(0, 300)}`);
          if (tries >= 90) { log.push(`${key} batch ${i} gave up: ${msg.slice(0, 160)}`); break; }
          await new Promise((r) => setTimeout(r, 60_000)); // free quota refills; wait rather than lose the batch
        }
      }
    }
  };
  await Promise.all([side("screenA"), side("screenB")]);
  return { queries, log, hits: hits.length, candidates: cands };
}

async function baseline(c: Cat, ledger: Ledger) {
  // the same first model as Crible's screen A, same temperature (0), one call
  const call = () => callJSON<{ products: string[] }>(SAME_MODEL, [
    { role: "user", content: `${c.baseline_prompt}\nReturn JSON {"products": [string]}.` },
  ], { purpose: "baseline list", ledger, maxTokens: 4000 }); // room for its hidden reasoning plus 80 names
  let res;
  for (let tries = 0; ; tries++) {
    try { res = await call(); break; } catch (e) { console.log(`${c.slug} baseline try ${tries + 1}: ${String(e instanceof Error ? e.message : e).slice(0, 300)}`); if (tries >= 90) throw e; await new Promise((r) => setTimeout(r, 60_000)); }
  }
  const { data, ref } = res;
  return { model: ref.model, names: (data.products ?? []).map(String).slice(0, 80) };
}

(async () => {
  for (const c of cats) {
    if (fs.existsSync(`evidence/runs/${c.slug}.json`) && !process.argv.includes("--redo")) { console.log(`${c.slug}: already run, skipped`); continue; }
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
