// Second look: when one page doesn't settle a criterion, the agent reads one more page from the
// product's own site and asks both screens again about the open criteria only. A quoted yes or no
// from that page settles the criterion and keeps the page it came from; anything else changes nothing.
import { agentAnswer } from "./run";
import type { Candidate, Criterion, Screen } from "./types";

/** The criteria a second page could settle: both screens answered, nothing was a quoted "no",
 *  and at least one criterion is still not a yes from both. Search snippets and products already
 *  given a second look get none. */
export function openCriteria(c: Candidate, criteria: Criterion[]): string[] {
  if (!c.page?.ok || c.page.kind === "snippets" || !c.screenA || !c.screenB || c.second) return [];
  const answers = criteria.map((cr) => agentAnswer(c, cr.id));
  if (answers.includes("no")) return [];
  return criteria.filter((_, i) => answers[i] !== "yes").map((cr) => cr.id);
}

/** Up to three other pages on the product's own site: its features and pricing pages, then pages
 *  search found there, then its about page. Pages about other products (alternatives, versus,
 *  comparison, best-of lists) are skipped: a quote from one can describe a rival. */
export function secondUrls(c: Candidate, max = 3): string[] {
  let origin: string;
  try { origin = new URL(c.url).origin; } catch { return []; }
  const seen = new Set([c.url, c.page?.url, origin, `${origin}/`].filter(Boolean) as string[]);
  const host = new URL(origin).hostname.replace(/^www\./, "");
  const own = c.hits.map((h) => h.url).filter((u) => u && !seen.has(u) && sameSite(u, host) && !aboutOthers(u));
  const out: string[] = [];
  for (const u of [`${origin}/features`, `${origin}/pricing`, ...own, `${origin}/about`]) {
    if (!seen.has(u)) { seen.add(u); out.push(u); }
    if (out.length >= max) break;
  }
  return out;
}

function aboutOthers(u: string): boolean {
  try { return /alternative|[-_/]vs[-_/.]|versus|compar|competitor|(^|[-_/])best[-_]|(^|[-_/])top-\d/i.test(new URL(u).pathname); }
  catch { return true; }
}

/** Folds the second page's answers into a screen: only a yes or no with a quote found on that
 *  page replaces the old answer, and it records the page it came from. */
export function mergeSecond(old: Screen | undefined, fresh: Screen | undefined, url: string): Screen | undefined {
  if (!old || !fresh) return old;
  const settled = fresh.judgements.filter((j) => j.answer !== "unclear" && j.quoteOk);
  if (!settled.length) return old;
  const ids = new Set(settled.map((j) => j.criterionId));
  return { ...old, judgements: [...old.judgements.filter((j) => !ids.has(j.criterionId)), ...settled.map((j) => ({ ...j, source: url }))] };
}

function sameSite(u: string, host: string): boolean {
  try {
    const h = new URL(u).hostname.replace(/^www\./, "");
    return h === host || h.endsWith(`.${host}`);
  } catch { return false; }
}
