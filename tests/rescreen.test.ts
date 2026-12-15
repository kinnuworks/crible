import { describe, expect, it, vi } from "vitest";
import { rescreenCriterion } from "../app/orchestrate";
import { newRun, type Run } from "../lib/run";
import type { Answer, Candidate } from "../lib/types";

// Orchestration only: fetch is replaced by a recorder, so this checks what the browser sends
// and how it merges answers. The model calls themselves are covered by the live tests.
const j = (id: string, a: Answer) => ({ criterionId: id, answer: a, quote: "q", quoteOk: true });
const cand = (id: string): Candidate => ({
  id, name: id, domain: id, url: `https://${id}.com`, hits: [], fromFounder: false,
  page: { url: "", title: "", text: "t".repeat(300), ok: true, fetchedAt: "" },
  screenA: { model: "a", family: "A", decision: "include", judgements: [j("c1", "yes"), j("c2", "yes")] },
  screenB: { model: "b", family: "B", decision: "include", judgements: [j("c1", "yes"), j("c2", "yes")] },
});

describe("re-checking one edited criterion", () => {
  it("sends only that criterion, in batches of three, and keeps every other answer", async () => {
    let run: Run = { ...newRun(), criteria: [{ id: "c1", text: "buyer" }, { id: "c2", text: "new wording" }], candidates: ["a", "b", "c", "d", "e"].map(cand) };
    const bodies: { which: string; criteria: { id: string }[]; candidates: { id: string }[] }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => {
      const b = JSON.parse(init.body);
      bodies.push(b);
      const screens = Object.fromEntries(b.candidates.map((c: { id: string }) => [c.id, { model: "m", family: "f", decision: "exclude", judgements: [j("c2", "no")] }]));
      return new Response(JSON.stringify({ result: { screens }, calls: [] }), { status: 200 });
    }));
    await rescreenCriterion(run, "c2", (fn) => { run = fn(run); }, () => {});
    vi.unstubAllGlobals();
    expect(bodies).toHaveLength(4); // 5 candidates in batches of 3, on each of the two screens
    expect(bodies.every((b) => b.criteria.length === 1 && b.criteria[0].id === "c2")).toBe(true);
    for (const c of run.candidates) {
      for (const s of [c.screenA!, c.screenB!]) {
        expect(s.judgements.find((x) => x.criterionId === "c1")?.answer).toBe("yes");
        expect(s.judgements.find((x) => x.criterionId === "c2")?.answer).toBe("no");
      }
    }
  });
});
