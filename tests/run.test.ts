import { describe, expect, it } from "vitest";
import { agentAnswer, agreementByCriterion, drawSample, funnel, newRun, toCSV, verdict, type Run } from "../lib/run";
import { dedupeByDomain, pageNamesProduct } from "../lib/merge";
import type { Answer, Candidate } from "../lib/types";

const screen = (answers: Answer[]) => ({
  model: "m", family: "f", decision: "unclear" as const,
  judgements: answers.map((a, i) => ({ criterionId: `c${i + 1}`, answer: a, quote: a === "unclear" ? "" : "quoted text", quoteOk: a !== "unclear" })),
});
const cand = (id: string, a: Answer[], b: Answer[], ok = true): Candidate => ({
  id, name: id, domain: `${id}.com`, url: `https://${id}.com`, hits: [], fromFounder: false,
  page: { url: `https://${id}.com`, title: id, text: "x".repeat(300), ok, fetchedAt: "" }, screenA: screen(a), screenB: screen(b),
});
const base = (): Run => ({ ...newRun(), criteria: [{ id: "c1", text: "buyer" }, { id: "c2", text: "job" }] });

describe("combining the two screens", () => {
  it("needs both screens to agree before calling yes", () => {
    const c = cand("a", ["yes", "yes"], ["yes", "unclear"]);
    expect(agentAnswer(c, "c1")).toBe("yes");
    expect(agentAnswer(c, "c2")).toBe("unclear");
  });
  it("a yes against a no is unclear, a no against unclear stays no", () => {
    expect(agentAnswer(cand("a", ["yes"], ["no"]), "c1")).toBe("unclear");
    expect(agentAnswer(cand("a", ["no"], ["unclear"]), "c1")).toBe("no");
  });
  it("verdicts: include only when every criterion is yes; any no excludes", () => {
    const run = base();
    expect(verdict(run, cand("a", ["yes", "yes"], ["yes", "yes"]))).toBe("include");
    expect(verdict(run, cand("b", ["yes", "no"], ["yes", "no"]))).toBe("exclude");
    expect(verdict(run, cand("c", ["yes", "yes"], ["yes", "unclear"]))).toBe("split");
    expect(verdict(run, cand("d", ["yes", "yes"], ["yes", "yes"], false))).toBe("not read");
  });
  it("the founder's own label overrides the agent", () => {
    const run = base();
    const c = cand("a", ["yes", "yes"], ["yes", "yes"]);
    run.blind.labels.a = { c2: "no" };
    expect(verdict(run, c)).toBe("exclude");
  });
});

describe("blind sample and agreement", () => {
  const run = base();
  run.candidates = [
    ...Array.from({ length: 10 }, (_, i) => cand(`in${i}`, ["yes", "yes"], ["yes", "yes"])),
    ...Array.from({ length: 10 }, (_, i) => cand(`out${i}`, ["no", "no"], ["no", "no"])),
    ...Array.from({ length: 10 }, (_, i) => cand(`sp${i}`, ["yes", "yes"], ["no", "yes"])),
  ];
  it("draws from every kind of verdict, deterministically", () => {
    const s = drawSample(run, 15);
    expect(s).toHaveLength(15);
    expect(new Set(s).size).toBe(15);
    expect(s.some((x) => x.startsWith("in")) && s.some((x) => x.startsWith("out")) && s.some((x) => x.startsWith("sp"))).toBe(true);
    expect(drawSample(run, 15)).toEqual(s);
  });
  it("scores only yes/no pairs and lists every split", () => {
    const r = { ...run, blind: { sample: ["in0", "out0", "sp0"], labels: { in0: { c1: "yes" as Answer }, out0: { c1: "yes" as Answer }, sp0: { c1: "no" as Answer } } } };
    const [c1] = agreementByCriterion(r);
    expect(c1.n).toBe(2); // sp0's agent answer on c1 is unclear, so it isn't scored
    expect(c1.raw).toBeCloseTo(0.5, 6);
    expect(c1.splits.map((s) => s.candidate.id).sort()).toEqual(["out0", "sp0"]);
  });
  it("funnel and CSV cover every read candidate", () => {
    const f = funnel(run);
    expect(f).toMatchObject({ read: 30, include: 10, exclude: 10, split: 10 });
    expect(toCSV(run).split("\n")).toHaveLength(31);
  });
});

describe("merging candidates", () => {
  it("merges by domain and keeps every source", () => {
    const a = { ...cand("x", [], []), id: "fireflies", name: "Fireflies.ai", domain: "fireflies.ai", hits: [{ url: "u1", title: "", snippet: "", via: "web" as const }] };
    const b = { ...a, id: "firefliesai", name: "Fireflies", hits: [{ url: "u2", title: "", snippet: "", via: "web" as const }] };
    const m = dedupeByDomain([a, b]);
    expect(m).toHaveLength(1);
    expect(m[0].name).toBe("Fireflies");
    expect(m[0].hits).toHaveLength(2);
  });
  it("rejects a page that never names the product", () => {
    expect(pageNamesProduct("Avoma", "Avoma is an AI meeting assistant")).toBe(true);
    expect(pageNamesProduct("Avoma", "This domain is for sale")).toBe(false);
  });
});

import { domainOf } from "../lib/sources";
describe("domains", () => {
  it("keeps open-source projects on the same code host apart", () => {
    expect(domainOf("https://github.com/TwiN/gatus")).toBe("github.com/twin/gatus");
    expect(domainOf("https://github.com/louislam/uptime-kuma/issues")).toBe("github.com/louislam/uptime-kuma");
    expect(domainOf("https://www.example.co.uk/pricing")).toBe("example.co.uk");
  });
});

describe("picks in the export", () => {
  it("carries the founder's reason into Markdown and CSV", async () => {
    const { newRun, toMarkdown, toCSV } = await import("../lib/run");
    const run = newRun();
    run.criteria = [{ id: "c1", text: "same job" }];
    run.candidates = [{ id: "acme", name: "Acme", url: "https://acme.example", domain: "acme.example", hits: [], page: { ok: true, text: "Acme does it", url: "https://acme.example" } } as never];
    run.picks = { acme: "closest" };
    run.pickWhy = { acme: "same buyer, same price" };
    expect(toMarkdown(run)).toContain("Acme: closest. Why: same buyer, same price");
    expect(toCSV(run).split("\n")[1]).toContain('"same buyer, same price"');
  });
});

describe("the founder's final call on a split", () => {
  it("overrides both the blind label and the agent, and is exported with its reason", async () => {
    const { newRun, verdict, toMarkdown } = await import("../lib/run");
    const run = newRun();
    run.criteria = [{ id: "c1", text: "same job" }];
    const c = { id: "acme", name: "Acme", url: "https://acme.example", domain: "acme.example", hits: [], page: { ok: true, text: "Acme", url: "https://acme.example" } } as never;
    run.candidates = [c];
    run.blind.labels = { acme: { c1: "no" } };
    expect(verdict(run, c)).toBe("exclude");
    run.settled = { "acme:c1": { answer: "yes", why: "their pricing page lists sales teams", agent: "yes", at: "2026-12-15T13:00:00Z" } };
    expect(verdict(run, c)).toBe("include");
    expect(toMarkdown(run)).toContain("Acme, c1: yes (the agent said yes). Why: their pricing page lists sales teams");
  });
});
