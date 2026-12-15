import { describe, expect, it } from "vitest";
import { newRun, pickStopwatch, timeSaved, type Run } from "../lib/run";
import type { Candidate } from "../lib/types";

const cand = (id: string): Candidate => ({
  id, name: id, domain: `${id}.com`, url: `https://${id}.com`, hits: [], fromFounder: false,
  page: { url: `https://${id}.com`, title: id, text: "x", ok: true, fetchedAt: "" },
});
const at = (min: number) => new Date(Date.UTC(2026, 11, 15, 10, 0) + min * 60_000).toISOString();

describe("time saved", () => {
  it("uses the founder's own timed products when there are any, not the study figure", () => {
    const run: Run = { ...newRun(), candidates: ["a", "b", "c", "d"].map(cand),
      stopwatch: [{ id: "a", startedAt: at(0), finishedAt: at(3) }, { id: "b", startedAt: at(3), finishedAt: at(4) }] };
    const t = timeSaved(run);
    expect(t.manualPerProduct).toBe(2);
    expect(t.manualSource).toBe("yours");
    expect(t.manualMinutes).toBe(8);
  });
  it("falls back to the published 1.2 minutes when the founder timed nothing", () => {
    const t = timeSaved({ ...newRun(), candidates: ["a", "b"].map(cand) });
    expect(t.manualSource).toBe("study");
    expect(t.manualMinutes).toBeCloseTo(2.4);
  });
  it("ignores a timed product the founder didn't finish", () => {
    const t = timeSaved({ ...newRun(), candidates: ["a"].map(cand), stopwatch: [{ id: "a", startedAt: at(0) }] });
    expect(t.manualSource).toBe("study");
  });
  it("picks products for the stopwatch from outside the blind sample", () => {
    const run: Run = { ...newRun(), candidates: ["a", "b", "c", "d"].map(cand), blind: { sample: ["a", "b"], labels: {} } };
    const ids = pickStopwatch(run, 2);
    expect(ids).toHaveLength(2);
    expect(ids.some((x) => run.blind.sample.includes(x))).toBe(false);
  });
});

describe("time in the export", () => {
  it("says whose per-product figure it used", async () => {
    const { toMarkdown } = await import("../lib/run");
    const run: Run = { ...newRun(), product: "p", candidates: ["a", "b"].map(cand),
      blind: { sample: [], labels: {}, startedAt: at(0), revealedAt: at(5) },
      stopwatch: [{ id: "a", startedAt: at(0), finishedAt: at(2) }] };
    expect(toMarkdown(run)).toContain("your own average over 1 product(s)");
  });
});

describe("stopwatch picks", () => {
  it("stay the same products before and after the first one is started", () => {
    const run: Run = { ...newRun(), candidates: ["a", "b", "c", "d"].map(cand), blind: { sample: ["c"], labels: {} } };
    expect(pickStopwatch(run, 2)).toEqual(["a", "b"]);
    expect(pickStopwatch({ ...run, stopwatch: [{ id: "a", startedAt: at(0) }] }, 2)).toEqual(["a", "b"]);
  });
});
