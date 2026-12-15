import { describe, expect, it } from "vitest";
import { rankCandidates } from "../lib/merge";
import type { Candidate } from "../lib/types";

const c = (name: string, via: ("web" | "model" | "founder")[], hits = 1): Candidate => ({
  id: name, name, domain: `${name}.com`, url: `https://${name}.com`, fromFounder: via.includes("founder"),
  hits: [...via.map((v, i) => ({ url: `u${name}${i}`, title: "", snippet: "", via: v })), ...Array.from({ length: Math.max(0, hits - via.length) }, (_, i) => ({ url: `x${name}${i}`, title: "", snippet: "", via: "web" as const }))],
});

describe("ranking candidates before the cap", () => {
  it("keeps the founder's rivals, then products found by both sources, first", () => {
    const out = rankCandidates([c("listicle", ["web"], 9), c("both", ["model", "web"]), c("mine", ["founder"])], 10);
    expect(out.map((x) => x.name)).toEqual(["mine", "both", "listicle"]);
  });
  it("alternates model-memory leads and search-only products so neither crowds out the other", () => {
    const web = Array.from({ length: 5 }, (_, i) => c(`w${i}`, ["web"], 10 - i));
    const model = Array.from({ length: 5 }, (_, i) => c(`m${i}`, ["model"]));
    const out = rankCandidates([...web, ...model], 4).map((x) => x.name);
    expect(out).toEqual(["w0", "m0", "w1", "m1"]);
  });
});
