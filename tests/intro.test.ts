import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { introProof, type Run } from "../lib/run";

// The first screen states what the saved run cost and how long the agent took, from the run's own log.
describe("introProof", () => {
  const run = JSON.parse(readFileSync("public/runs/example.json", "utf8")) as Run;

  it("takes agent minutes, accepted calls and tokens from the run log", () => {
    const p = introProof(run);
    const ok = run.calls.filter((c) => c.ok);
    expect(p.calls).toBe(ok.length);
    expect(p.tokens).toBe(ok.reduce((s, c) => s + c.promptTokens + c.completionTokens, 0));
    expect(p.agentMinutes).toBeCloseTo((Date.parse(run.agentFinishedAt!) - Date.parse(run.agentStartedAt!)) / 60000, 5);
  });

  it("prices reading by hand with the published per-record figure, labelled as an estimate", () => {
    const p = introProof(run);
    expect(p.manualSource).toBe("study");
    expect(p.manualMinutes).toBeCloseTo(p.read * 1.2, 5);
  });

  it("returns NaN agent minutes when the run has no agent times", () => {
    const p = introProof({ ...run, agentStartedAt: undefined, agentFinishedAt: undefined });
    expect(Number.isNaN(p.agentMinutes)).toBe(true);
  });
});
