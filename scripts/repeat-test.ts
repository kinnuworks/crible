// Repeat test: runs both screens a second time on the saved demo run (same page text, criteria,
// batch size and default free model pools as the live app) and compares the answers with the saved ones.
// Usage: npx tsx --conditions=react-server scripts/repeat-test.ts            (compares with the saved run's answers)
//        npx tsx --conditions=react-server scripts/repeat-test.ts --again    (a second run of today's code, compared with
//                                                                             evidence/runs/repeat.json: run-to-run only)
// Writes evidence/runs/repeat.json (or repeat-2.json with --again) and prints the agreement figures.
import fs from "node:fs";
import "../tests/setup-env";
import { POOLS, type Ledger } from "../lib/llm";
import { SCREEN_BATCH, screenBatch } from "../lib/screen";
import { agentAnswer, verdict, type Run } from "../lib/run";
import type { Candidate, Screen } from "../lib/types";

const AGAIN = process.argv.includes("--again");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function screenAll(run: Run, cands: Candidate[], which: "screenA" | "screenB", ledger: Ledger) {
  const out = new Map<string, Screen>();
  for (let i = 0; i < cands.length; i += SCREEN_BATCH) {
    const batch = cands.slice(i, i + SCREEN_BATCH);
    for (let attempt = 1; ; attempt++) {
      try {
        const m = await screenBatch(which === "screenA" ? POOLS.screenA : POOLS.screenB, batch, run.criteria, run.product, ledger, which);
        for (const [k, v] of m) out.set(k, v);
        break;
      } catch (e) {
        console.log(`${which} batch ${i / SCREEN_BATCH} try ${attempt}: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`);
        if (attempt >= 40) throw e;
        await sleep(60_000);
      }
    }
    console.log(`${which}: ${Math.min(i + SCREEN_BATCH, cands.length)} of ${cands.length}`);
  }
  // as the app does since 590baf4: a product the model left out of its batch is asked about again on its own
  if (AGAIN) for (const c of cands.filter((x) => !out.has(x.id))) {
    for (let attempt = 1; attempt <= 40; attempt++) {
      try { const m = await screenBatch(which === "screenA" ? POOLS.screenA : POOLS.screenB, [c], run.criteria, run.product, ledger, which); for (const [k, v] of m) out.set(k, v); break; }
      catch (e) { console.log(`${which} retry ${c.name} try ${attempt}: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`); await sleep(60_000); }
    }
  }
  return out;
}

(async () => {
  const run: Run = JSON.parse(fs.readFileSync("public/runs/example.json", "utf8"));
  const cands = run.candidates.filter((c) => c.page?.ok && c.screenA && c.screenB);
  const ledger: Ledger = { calls: [] };
  const t0 = Date.now();
  const [a, b] = await Promise.all([screenAll(run, cands, "screenA", ledger), screenAll(run, cands, "screenB", ledger)]);
  const noLabels = { ...run, blind: { sample: [], labels: {} }, settled: {} } as Run;
  let same = 0, total = 0, vSame = 0, quotes = 0, verbatim = 0, bSame = 0, bTotal = 0, vbSame = 0, vbTotal = 0;
  // with --again, "before" is the first repeat run (today's code), not the saved run
  const base = AGAIN ? new Map((JSON.parse(fs.readFileSync("evidence/runs/repeat.json", "utf8")).rows as { id: string; screenA?: Screen; screenB?: Screen }[]).map((r) => [r.id, r])) : undefined;
  const rows = cands.map((c0) => {
    const b0 = base?.get(c0.id);
    const c: Candidate = base ? { ...c0, screenA: b0?.screenA, screenB: b0?.screenB } : c0;
    const again: Candidate = { ...c, screenA: a.get(c.id), screenB: b.get(c.id) };
    const answers = run.criteria.map((cr) => {
      const before = c.screenA && c.screenB ? agentAnswer(c, cr.id) : "missing", after = again.screenA && again.screenB ? agentAnswer(again, cr.id) : "missing";
      total++; if (before === after) same++;
      if (before !== "missing" && after !== "missing") { bTotal++; if (before === after) bSame++; }
      return { criterion: cr.id, before, after };
    });
    for (const s of [again.screenA, again.screenB]) for (const j of s?.judgements ?? []) {
      if (j.answer !== "unclear" && j.quote) { quotes++; if (j.quoteOk) verbatim++; }
    }
    const vb = c.screenA && c.screenB ? verdict(noLabels, c) : "missing", va = again.screenA && again.screenB ? verdict(noLabels, again) : "missing";
    if (vb === va) vSame++;
    if (vb !== "missing" && va !== "missing") { vbTotal++; if (vb === va) vbSame++; }
    return { id: c.id, name: c.name, verdictBefore: vb, verdictAfter: va, answers, screenA: again.screenA, screenB: again.screenB };
  });
  const result = {
    run: "public/runs/example.json", against: AGAIN ? "evidence/runs/repeat.json" : "the saved run", products: cands.length, answers: { same, total }, verdicts: { same: vSame, total: cands.length },
    bothAnswered: { answers: { same: bSame, total: bTotal }, verdicts: { same: vbSame, total: vbTotal } },
    quotes: { verbatim, shown: quotes }, seconds: Math.round((Date.now() - t0) / 1000),
    calls: ledger.calls.length, models: [...new Set(ledger.calls.map((c) => `${c.provider}:${c.model}`))], rows, ledger: ledger.calls,
  };
  fs.writeFileSync(AGAIN ? "evidence/runs/repeat-2.json" : "evidence/runs/repeat.json", JSON.stringify(result, null, 1));
  console.log(`answers the same: ${same} of ${total}; verdicts the same: ${vSame} of ${cands.length}; quotes verbatim: ${verbatim} of ${quotes}; where both runs answered: answers ${bSame} of ${bTotal}, verdicts ${vbSame} of ${vbTotal}; models ${result.models.join(", ")}`);
})();
