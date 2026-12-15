import { describe, expect, it } from "vitest";
import { agreementStats, bootstrapInterval, wilson, type Pair } from "../lib/agreement";

const rep = (p: Pair, k: number): Pair[] => Array.from({ length: k }, () => p);

describe("agreement maths, checked against hand-worked cases", () => {
  it("McHugh-style 2x2: 20 yes/yes, 5 yes/no, 10 no/yes, 15 no/no", () => {
    // po = 35/50 = 0.70; p1 = 25/50 = .5, p2 = 30/50 = .6; pe = .5*.6 + .5*.4 = .50; kappa = .2/.5 = .40
    const pairs = [...rep([true, true], 20), ...rep([true, false], 5), ...rep([false, true], 10), ...rep([false, false], 15)];
    const s = agreementStats(pairs);
    expect(s.raw).toBeCloseTo(0.7, 6);
    expect(s.kappa).toBeCloseTo(0.4, 6);
    expect(s.pabak).toBeCloseTo(0.4, 6);
    // AC1: pi = .55, pe = 2*.55*.45 = .495; (.7-.495)/(.505) = .40594
    expect(s.ac1).toBeCloseTo(0.405941, 5);
  });
  it("kappa paradox: high raw agreement, low kappa when most are excluded", () => {
    const pairs = [...rep([false, false], 17), ...rep([true, false], 1), ...rep([false, true], 1), ...rep([true, true], 1)];
    const s = agreementStats(pairs);
    expect(s.raw).toBeCloseTo(0.9, 6);
    expect(s.kappa).toBeLessThan(0.5);
    expect(s.ac1).toBeGreaterThan(s.kappa);
  });
  it("Wilson interval for 8 of 10", () => {
    const [lo, hi] = wilson(8, 10);
    expect(lo).toBeCloseTo(0.4902, 3);
    expect(hi).toBeCloseTo(0.9433, 3);
  });
  it("bootstrap is deterministic for a seed and brackets the estimate", () => {
    const pairs = [...rep([true, true], 8), ...rep([false, false], 8), ...rep([true, false], 4)];
    const f = (p: Pair[]) => agreementStats(p).raw;
    const a = bootstrapInterval(pairs, f), b = bootstrapInterval(pairs, f);
    expect(a).toEqual(b);
    expect(a[0]).toBeLessThan(0.8);
    expect(a[1]).toBeGreaterThan(0.8);
  });
});
