// Replays the second look on a saved back-test run: the same candidates, pages and first screens,
// plus one more page from each unsettled product's own site, screened again on its open criteria
// by the same two models. Writes evidence/runs/<slug>-second.json; score it with
//   python3 evidence/score.py --split build --suffix -second
// Usage: npx tsx --conditions=react-server scripts/second-look.ts [--only note-taking]
import fs from "node:fs";
import "../tests/setup-env";
import { POOLS, ledgerTotals, type Ledger } from "../lib/llm";
import { readPage } from "../lib/sources";
import { guardPage } from "../lib/injection";
import { pageNamesProduct } from "../lib/merge";
import { SCREEN_BATCH, screenBatch } from "../lib/screen";
import { mergeSecond, openCriteria, secondUrls } from "../lib/second";
import type { Candidate, Criterion } from "../lib/types";

type Cat = { slug: string; split: string; product: string; criteria: Criterion[] };
const arg = (k: string) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : undefined);
const split = arg("--split") ?? "build";
const only = arg("--only");
const cats: Cat[] = JSON.parse(fs.readFileSync("evidence/categories.json", "utf8")).categories
  .filter((c: Cat) => c.split === split && (!only || c.slug === only));
// the same two models the back-test pinned (scripts/backtest.ts)
const pools = {
  screenA: POOLS.screenA.filter((m) => /gpt-oss-120b/.test(m.model) && m.provider === "groq"),
  screenB: POOLS.screenB.filter((m) => /qwen3\.8-27b/.test(m.model) && m.provider === "groq"),
};

(async () => {
  for (const c of cats) {
    const src = `evidence/runs/${c.slug}.json`, dst = `evidence/runs/${c.slug}-second.json`;
    if (!fs.existsSync(src)) { console.log(`${c.slug}: no saved run, skipped`); continue; }
    if (fs.existsSync(dst) && !process.argv.includes("--redo")) { console.log(`${c.slug}: already replayed, skipped`); continue; }
    const run = JSON.parse(fs.readFileSync(src, "utf8"));
    const cands: Candidate[] = run.crible.candidates;
    const ledger: Ledger = { calls: [] };
    const t0 = Date.now();
    const need = cands.filter((x) => openCriteria(x, c.criteria).length > 0);
    console.log(`${c.slug}: ${need.length} of ${cands.length} candidates have open criteria and no "no"`);
    for (let i = 0; i < need.length; i += 5) {
      await Promise.all(need.slice(i, i + 5).map(async (x) => {
        const open = openCriteria(x, c.criteria);
        let page = { url: "", title: "", text: "", ok: false, kind: "site" as const, error: "no second page on the product's site could be read", fetchedAt: new Date().toISOString() };
        for (const u of secondUrls(x)) {
          const p = await readPage(u);
          if (p.ok && pageNamesProduct(x.name, p.text)) { page = guardPage({ ...p, kind: "site" as const }) as typeof page; break; }
        }
        x.second = { page, criteria: open };
      }));
    }
    const read = need.filter((x) => x.second?.page.ok);
    console.log(`${c.slug}: second page read for ${read.length} of ${need.length}`);
    const side = async (key: "screenA" | "screenB") => {
      const groups = new Map<string, Candidate[]>();
      for (const x of read) groups.set(x.second!.criteria.join(","), [...(groups.get(x.second!.criteria.join(",")) ?? []), x]);
      for (const [ids, group] of groups) {
        const criteria = c.criteria.filter((cr) => ids.split(",").includes(cr.id));
        for (let i = 0; i < group.length; i += SCREEN_BATCH) {
          const batch = group.slice(i, i + SCREEN_BATCH);
          for (let tries = 0; ; tries++) {
            try {
              const m = await screenBatch(pools[key], batch.map((x) => ({ ...x, url: x.second!.page.url, page: x.second!.page })), criteria, c.product, ledger, `second look ${key}`);
              for (const x of batch) x[key] = mergeSecond(x[key], m.get(x.id), x.second!.page.url);
              break;
            } catch (e) {
              const msg = e instanceof Error ? e.message : String(e);
              console.log(`${c.slug} second ${key} [${ids}] batch ${i}/${group.length} try ${tries + 1}: ${msg.slice(0, 200)}`);
              if (tries >= 90) { console.log(`${c.slug} second ${key} gave up on a batch`); break; }
              await new Promise((r) => setTimeout(r, 60_000));
            }
          }
        }
      }
    };
    await Promise.all([side("screenA"), side("screenB")]);
    run.second = { ledger: ledger.calls, totals: ledgerTotals(ledger), seconds: Math.round((Date.now() - t0) / 1000), needed: need.length, read: read.length };
    fs.writeFileSync(dst, JSON.stringify(run, null, 1));
    console.log(`${c.slug}: ${run.second.seconds}s, ${JSON.stringify(run.second.totals)} -> ${dst}`);
  }
})();
