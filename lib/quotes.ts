// Every quote Crible shows must appear in the page it cites. Models paraphrase
// (45 of 51 quotes were verbatim in our first free-tier run), so this check runs
// on every quote, and a quote that fails it is never shown as evidence.

const QUOTE_CHARS: Record<string, string> = {
  "‘": "'", "’": "'", "‚": "'", "‛": "'",
  "“": '"', "”": '"', "„": '"', "«": '"', "»": '"',
  "–": "-", "—": "-", "−": "-", " ": " ", "…": "...",
};

/** Lower-case, unify typographic quotes and dashes, collapse whitespace. */
export function normalizeText(s: string): string {
  let out = "";
  for (const ch of s) out += QUOTE_CHARS[ch] ?? ch;
  return out.replace(/\s+/g, " ").trim().toLowerCase();
}

export type QuoteCheck = { ok: boolean; reason?: "empty" | "too_short" | "not_found" };

/** True only when the quote appears in the source text after normalizing
 *  whitespace, case, typographic quotes and dashes. Nothing looser. */
export function verifyQuote(quote: string, source: string, minChars = 12): QuoteCheck {
  const q = normalizeText(quote ?? "");
  if (!q) return { ok: false, reason: "empty" };
  if (q.length < minChars) return { ok: false, reason: "too_short" };
  return normalizeText(source ?? "").includes(q) ? { ok: true } : { ok: false, reason: "not_found" };
}
