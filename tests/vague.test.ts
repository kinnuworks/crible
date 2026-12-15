import { describe, expect, it } from "vitest";
import { vagueWords } from "../lib/vague";

describe("vagueWords", () => {
  it("flags words two readers apply differently", () => {
    expect(vagueWords("Designed for small teams with a simple setup").map((v) => v.word)).toEqual(["small", "simple"]);
  });
  it("leaves a measurable criterion alone", () => {
    expect(vagueWords("Sells seats to B2B sales teams of 5 to 50 reps")).toEqual([]);
  });
  it("matches whole words only", () => {
    expect(vagueWords("Smallpdf-style document tools")).toEqual([]);
  });
});
