import { describe, expect, it } from "vitest";
import { mergeSecond, openCriteria, secondUrls } from "@/lib/second";
import { agentAnswer } from "@/lib/run";
import type { Answer, Candidate, Criterion, Screen } from "@/lib/types";

const criteria: Criterion[] = [{ id: "C1", text: "Same job" }, { id: "C2", text: "Same users" }];
const screen = (a: Record<string, Answer>): Screen => ({
  model: "m", family: "f", decision: "unclear",
  judgements: Object.entries(a).map(([criterionId, answer]) => ({ criterionId, answer, quote: answer === "unclear" ? "" : "q", quoteOk: answer !== "unclear" })),
});
const cand = (a: Record<string, Answer>, b: Record<string, Answer>, extra: Partial<Candidate> = {}): Candidate => ({
  id: "x", name: "Acme", domain: "acme.com", url: "https://acme.com/", fromFounder: false,
  hits: [
    { url: "https://acme.com/blog/launch", title: "", snippet: "", via: "web" },
    { url: "https://other.com/acme-review", title: "", snippet: "", via: "web" },
  ],
  page: { url: "https://acme.com/", title: "Acme", text: "Acme does things", ok: true, fetchedAt: "", kind: "site" },
  screenA: screen(a), screenB: screen(b), ...extra,
});

describe("second look: who gets one", () => {
  it("a product with a criterion neither screen could settle, and no 'no', gets a second look on that criterion only", () => {
    expect(openCriteria(cand({ C1: "yes", C2: "unclear" }, { C1: "yes", C2: "unclear" }), criteria)).toEqual(["C2"]);
  });
  it("a split between the two screens is open too", () => {
    expect(openCriteria(cand({ C1: "yes", C2: "yes" }, { C1: "yes", C2: "unclear" }), criteria)).toEqual(["C2"]);
  });
  it("a product already excluded with a quoted 'no' gets none: reading more can't make it a rival", () => {
    expect(openCriteria(cand({ C1: "no", C2: "unclear" }, { C1: "no", C2: "unclear" }), criteria)).toEqual([]);
  });
  it("a product both screens settled gets none", () => {
    expect(openCriteria(cand({ C1: "yes", C2: "yes" }, { C1: "yes", C2: "yes" }), criteria)).toEqual([]);
  });
  it("none before both screens have answered, none for search snippets, none twice", () => {
    expect(openCriteria(cand({ C1: "unclear", C2: "yes" }, {}, { screenB: undefined }), criteria)).toEqual([]);
    const snip = cand({ C1: "unclear", C2: "yes" }, { C1: "unclear", C2: "yes" });
    snip.page = { ...snip.page!, kind: "snippets" };
    expect(openCriteria(snip, criteria)).toEqual([]);
    const done = cand({ C1: "unclear", C2: "yes" }, { C1: "unclear", C2: "yes" }, { second: { page: snip.page!, criteria: ["C1"] } });
    expect(openCriteria(done, criteria)).toEqual([]);
  });
});

describe("second look: which page", () => {
  it("tries the product's features and pricing pages first, then its own other pages from search, never another site", () => {
    const urls = secondUrls(cand({}, {}));
    expect(urls[0]).toBe("https://acme.com/features");
    expect(urls[1]).toBe("https://acme.com/pricing");
    expect(urls).toContain("https://acme.com/blog/launch");
    expect(urls.every((u) => new URL(u).hostname.endsWith("acme.com"))).toBe(true);
    expect(urls).not.toContain("https://acme.com/");
    expect(urls.length).toBeLessThanOrEqual(3);
  });

  it("never picks a page about other products: alternatives, versus, comparison or best-of pages", () => {
    const c = cand({}, {}, { hits: [
      { url: "https://acme.com/learn/onenote-alternatives", title: "", snippet: "", via: "web" },
      { url: "https://acme.com/blog/acme-vs-notion", title: "", snippet: "", via: "web" },
      { url: "https://acme.com/compare/evernote", title: "", snippet: "", via: "web" },
      { url: "https://acme.com/blog/best-note-taking-apps", title: "", snippet: "", via: "web" },
      { url: "https://acme.com/competitors", title: "", snippet: "", via: "web" },
    ] });
    const urls = secondUrls(c, 10);
    expect(urls.some((u) => /alternatives|-vs-|compare|best-|competitors/.test(u))).toBe(false);
    expect(urls).toContain("https://acme.com/features");
  });
});

describe("second look: merging what it found", () => {
  it("a quoted yes from the second page settles the criterion and records which page it came from", () => {
    const c = cand({ C1: "yes", C2: "unclear" }, { C1: "yes", C2: "unclear" });
    const url = "https://acme.com/features";
    const merged = {
      ...c,
      screenA: mergeSecond(c.screenA, screen({ C2: "yes" }), url),
      screenB: mergeSecond(c.screenB, screen({ C2: "yes" }), url),
    };
    expect(agentAnswer(merged, "C2")).toBe("yes");
    expect(merged.screenA!.judgements.find((j) => j.criterionId === "C2")!.source).toBe(url);
    expect(merged.screenA!.judgements.find((j) => j.criterionId === "C1")!.source).toBeUndefined();
  });
  it("an 'unclear' or an unverified quote on the second page changes nothing", () => {
    const c = cand({ C1: "yes", C2: "unclear" }, { C1: "yes", C2: "unclear" });
    const fresh = screen({ C2: "yes" });
    fresh.judgements[0].quoteOk = false;
    expect(mergeSecond(c.screenA, fresh, "u")).toEqual(c.screenA);
    expect(mergeSecond(c.screenA, screen({ C2: "unclear" }), "u")).toEqual(c.screenA);
  });
});

describe("second look: the read route", () => {
  it("reads only the product's own site for a second page, and never falls back to search snippets", async () => {
    const { vi } = await import("vitest");
    const { POST: read } = await import("../app/api/read/route");
    const asked: string[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = vi.fn(async (u: string | URL | Request) => {
      const s = String(u);
      asked.push(s);
      if (s.includes("acme.com/features")) return new Response(`Title: Acme features\n\nAcme is built for small accounting teams. ${"Acme features. ".repeat(30)}`);
      return new Response("not found", { status: 404 });
    }) as typeof fetch;
    try {
      const res = await read(new Request("http://localhost/api/read", {
        method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.7" },
        body: JSON.stringify({ items: [
          { id: "a", name: "Acme", url: "https://acme.com/", hits: [{ url: "https://x.com", title: "Acme", snippet: "Acme is great ".repeat(20), via: "web" }],
            second: ["https://evil.example.org/acme", "https://acme.com/pricing", "https://acme.com/features"] },
          { id: "b", name: "Acme", url: "https://acme.com/", hits: [{ url: "https://x.com", title: "Acme", snippet: "Acme is great ".repeat(20), via: "web" }],
            second: ["https://acme.com/about"] },
        ] }),
      }));
      const j = await res.json();
      expect(asked.some((u) => u.includes("evil.example.org"))).toBe(false);
      const a = j.result.pages.find((p: { id: string }) => p.id === "a").page;
      expect(a.ok).toBe(true);
      expect(a.url).toBe("https://acme.com/features");
      const b = j.result.pages.find((p: { id: string }) => p.id === "b").page;
      expect(b.ok).toBe(false);
      expect(b.kind).not.toBe("snippets");
    } finally {
      globalThis.fetch = real;
    }
  });
});
