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

describe("a product a model skips in its batch is asked about again", () => {
  it("re-screens it on its own, so it doesn't stay 'unclear' by omission (found by the repeat test, 18 Dec)", async () => {
    const { advance } = await import("../app/orchestrate");
    const bare = (id: string): Candidate => ({ ...cand(id), screenA: undefined, screenB: undefined });
    let run: Run = {
      ...newRun(), criteria: [{ id: "c1", text: "buyer" }, { id: "c2", text: "job" }],
      queries: ["q"], hits: [{ title: "t", url: "https://x.com", snippet: "s", source: "web", query: "q" }] as unknown as Run["hits"],
      recalled: true, extracted: 1, sitesLooked: true, candidates: ["a", "b", "c"].map(bare),
    };
    const seen: string[][] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: { body: string }) => {
      const b = JSON.parse(init.body);
      if (url !== "/api/screen") return new Response(JSON.stringify({ result: { pages: [] }, calls: [] }), { status: 200 });
      const ids: string[] = b.candidates.map((c: { id: string }) => c.id);
      seen.push(ids);
      // the model leaves out "b" whenever it is screened with others
      const answered = ids.length > 1 ? ids.filter((id) => id !== "b") : ids;
      const screens = Object.fromEntries(answered.map((id) => [id, { model: "m", family: "f", decision: "include", judgements: [j("c1", "yes"), j("c2", "yes")] }]));
      return new Response(JSON.stringify({ result: { screens }, calls: [] }), { status: 200 });
    }));
    await advance(run, (fn) => { run = fn(run); }, () => {});
    vi.unstubAllGlobals();
    for (const c of run.candidates) {
      expect(c.screenA, c.id).toBeDefined();
      expect(c.screenB, c.id).toBeDefined();
    }
    expect(seen.filter((ids) => ids.length === 1 && ids[0] === "b")).toHaveLength(2); // once per screen
  });
});
