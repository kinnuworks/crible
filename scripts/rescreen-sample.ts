// Re-screens a few products of the saved run with the current prompt, to compare answers before and after a prompt change.
// Usage: npx tsx --conditions=react-server scripts/rescreen-sample.ts Pingdom "Better Stack" ...
import fs from "node:fs";
import "../tests/setup-env";
import { POOLS, type Ledger } from "../lib/llm";
import { screenBatch } from "../lib/screen";
import type { Run } from "../lib/run";

(async () => {
  const run: Run = JSON.parse(fs.readFileSync("public/runs/example.json", "utf8"));
  const names = process.argv.slice(2);
  const cands = run.candidates.filter((c) => names.includes(c.name));
  const ledger: Ledger = { calls: [] };
  for (let i = 0; i < cands.length; i += 3) {
    const batch = cands.slice(i, i + 3);
    const m = await screenBatch(POOLS.screenA, batch, run.criteria, run.product, ledger, "screenA");
    for (const c of batch) {
      const before = c.screenA?.judgements.map((j) => `${j.criterionId}=${j.answer}`).join(" ");
      const after = m.get(c.id)?.judgements.map((j) => `${j.criterionId}=${j.answer}${j.quote ? ` "${j.quote.slice(0, 60)}"` : ""}`).join(" | ");
      console.log(`${c.name}\n  before: ${before}\n  after:  ${after}`);
    }
  }
})();
