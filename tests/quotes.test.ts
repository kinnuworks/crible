import { describe, expect, it } from "vitest";
import { verifyQuote } from "../lib/quotes";

const page = `Gong records your calls.\n  It writes   the notes into Salesforce — automatically. “Built for revenue teams.”`;

describe("verifyQuote", () => {
  it("accepts an exact quote", () => expect(verifyQuote("Gong records your calls.", page).ok).toBe(true));
  it("ignores whitespace, case and typographic marks", () => {
    expect(verifyQuote("it writes the notes into salesforce - automatically", page).ok).toBe(true);
    expect(verifyQuote('"Built for revenue teams."', page).ok).toBe(true);
  });
  it("rejects a paraphrase", () =>
    expect(verifyQuote("Gong writes call notes into Salesforce", page)).toEqual({ ok: false, reason: "not_found" }));
  it("rejects empty and very short quotes", () => {
    expect(verifyQuote("", page).reason).toBe("empty");
    expect(verifyQuote("Gong", page).reason).toBe("too_short");
  });
});
