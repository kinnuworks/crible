"use client";
// Drives a run step by step from the browser. Each step is one small API call, so a
// free-tier limit pauses the run where it is instead of losing it.
import type { CallRow, Run } from "@/lib/run";
import type { Candidate } from "@/lib/types";
import { dedupeByDomain, founderCandidates, rankCandidates } from "@/lib/merge";
import { MAX_CANDIDATES } from "@/lib/limits";
import { mergeSecond, openCriteria, secondUrls } from "@/lib/second";

export class Paused extends Error {
  constructor(msg: string, readonly quota = false, readonly calls: CallRow[] = []) { super(msg); }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Free per-minute limits refill within a minute, so a quota refusal waits and tries again
 *  (up to about four minutes) before the run pauses for the founder. */
let recordCalls: (calls: CallRow[]) => void = () => {};
async function withRefill<T>(fn: () => Promise<T>, log: (s: string) => void): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await fn(); }
    catch (e) {
      if (e instanceof Paused) recordCalls(e.calls); // refused calls count in the run's budget too
      if (!(e instanceof Paused) || !e.quota || attempt >= 5) throw e;
      for (let s = 40; s > 0; s -= 5) { log(`Free per-minute limit reached; trying again in ${s} s`); await wait(5000); }
    }
  }
}

async function post<T>(path: string, body: unknown, groqKey?: string): Promise<{ result: T; calls: CallRow[] }> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(groqKey ? { "x-groq-key": groqKey } : {}) },
    body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Paused(j.error ?? `HTTP ${res.status}`, Boolean(j.quota) || res.status === 429, j.calls ?? []);
  return j;
}

export async function suggestCriteria(product: string, groqKey?: string) {
  return post<{ criteria: string[] }>("/api/criteria", { product }, groqKey);
}

type Update = (fn: (r: Run) => Run) => void;

const SCREEN_BATCH = 3;

export async function advance(run: Run, update: Update, log: (s: string) => void, groqKey?: string): Promise<void> {
  const addCalls = (calls: CallRow[]) => update((r) => ({ ...r, calls: [...r.calls, ...(calls ?? [])] }));
  recordCalls = addCalls;

  if (run.queries.length === 0) {
    log("Writing search queries");
    const { result, calls } = await post<{ queries: string[] }>("/api/plan", { product: run.product, known: run.known }, groqKey);
    addCalls(calls);
    update((r) => ({ ...r, queries: result.queries }));
    run = { ...run, queries: result.queries };
  }
  if (run.hits.length === 0) {
    log(`Searching the web and Hacker News with ${run.queries.length} queries`);
    const { result } = await withRefill(() => post<{ hits: Run["hits"]; log: string[] }>("/api/gather", { queries: run.queries }), log);
    update((r) => ({ ...r, hits: result.hits, searchLog: result.log }));
    run = { ...run, hits: result.hits };
  }
  if (!run.recalled) {
    log("Adding the products an AI model names from memory, and your own list");
    const { result, calls } = await withRefill(() => post<{ candidates: Candidate[] }>("/api/recall", { product: run.product }, groqKey), log);
    addCalls(calls);
    const cands = dedupeByDomain([...founderCandidates(run.known), ...result.candidates, ...run.candidates]);
    update((r) => ({ ...r, candidates: cands, recalled: true }));
    run = { ...run, candidates: cands, recalled: true };
  }
  const extracted = run.extracted ?? 0;
  if (extracted < run.hits.length) {
    let cands = run.candidates;
    for (let i = extracted; i < run.hits.length; i += 12) {
      log(`Naming the products in search results ${i + 1}-${Math.min(i + 12, run.hits.length)} of ${run.hits.length}`);
      const { result, calls } = await withRefill(() => post<{ candidates: Candidate[] }>("/api/extract", { hits: run.hits.slice(i, i + 12), product: run.product }, groqKey), log);
      addCalls(calls);
      cands = dedupeByDomain([...cands, ...result.candidates]);
      const done = Math.min(i + 12, run.hits.length);
      update((r) => ({ ...r, candidates: cands, extracted: done })); // saved after every chunk, so a pause loses nothing
    }
    run = { ...run, candidates: cands, extracted: run.hits.length };
  }
  if (!run.sitesLooked) {
    let cands = run.candidates;
    const missing = cands.filter((c) => !c.url);
    for (let i = 0; i < missing.length; i += 25) {
      log(`Looking up the sites of ${missing.length} products named without a link`);
      const { result, calls } = await post<{ sites: { id: string; url: string; domain: string }[] }>("/api/websites", { candidates: missing.slice(i, i + 25) }, groqKey);
      addCalls(calls);
      const by = new Map(result.sites.map((s) => [s.id, s]));
      cands = cands.map((c) => (by.has(c.id) ? { ...c, url: by.get(c.id)!.url, domain: by.get(c.id)!.domain } : c));
    }
    const knownLower = run.known.map((k) => k.toLowerCase());
    cands = rankCandidates(dedupeByDomain(cands).filter((c) => c.url)
      .map((c) => ({ ...c, fromFounder: c.fromFounder || knownLower.some((k) => c.name.toLowerCase().includes(k)) })), MAX_CANDIDATES);
    update((r) => ({ ...r, candidates: cands, sitesLooked: true }));
    run = { ...run, candidates: cands, sitesLooked: true };
  }
  const toRead = run.candidates.filter((c) => !c.page);
  for (let i = 0; i < toRead.length; i += 5) {
    const items = toRead.slice(i, i + 5);
    log(`Reading product sites ${i + 1}-${Math.min(i + 5, toRead.length)} of ${toRead.length}`);
    const { result } = await withRefill(() => post<{ pages: { id: string; page: Candidate["page"] }[] }>("/api/read", { items: items.map((c) => ({ id: c.id, name: c.name, url: c.url, hits: c.hits })) }), log);
    const byId = new Map(result.pages.map((p) => [p.id, p.page]));
    update((r) => ({ ...r, candidates: r.candidates.map((c) => (byId.has(c.id) ? { ...c, page: byId.get(c.id) } : c)) }));
    run = { ...run, candidates: run.candidates.map((c) => (byId.has(c.id) ? { ...c, page: byId.get(c.id) } : c)) };
  }
  const screenSide = async (which: "A" | "B") => {
    const key = which === "A" ? "screenA" : "screenB";
    const todo = run.candidates.filter((c) => c.page?.ok && !c[key]);
    for (let i = 0; i < todo.length; i += SCREEN_BATCH) {
      const batch = todo.slice(i, i + SCREEN_BATCH);
      log(`Screen ${which}: ${Math.min(i + SCREEN_BATCH, todo.length)} of ${todo.length}`);
      const { result, calls } = await withRefill(() => post<{ screens: Record<string, Candidate["screenA"]> }>(
        "/api/screen", { which, product: run.product, criteria: run.criteria, candidates: batch }, groqKey), log);
      addCalls(calls);
      const put = (c: Candidate) => (result.screens[c.id] ? { ...c, [key]: result.screens[c.id] } : c);
      update((r) => ({ ...r, candidates: r.candidates.map(put) }));
      run = { ...run, candidates: run.candidates.map(put) };
    }
    // a model sometimes leaves a product out of its answer for a batch; ask about each one again on its own
    for (const c of run.candidates.filter((x) => x.page?.ok && !x[key] && todo.some((t) => t.id === x.id))) {
      log(`Screen ${which}: asking again about ${c.name}, which the model left out`);
      const { result, calls } = await withRefill(() => post<{ screens: Record<string, Candidate["screenA"]> }>(
        "/api/screen", { which, product: run.product, criteria: run.criteria, candidates: [c] }, groqKey), log);
      addCalls(calls);
      const put = (x: Candidate) => (result.screens[x.id] ? { ...x, [key]: result.screens[x.id] } : x);
      update((r) => ({ ...r, candidates: r.candidates.map(put) }));
      run = { ...run, candidates: run.candidates.map(put) };
    }
  };
  // the two screens use different models with separate free quotas, so they run side by side
  await Promise.all([screenSide("A"), screenSide("B")]);
  await secondLook(run, update, addCalls, log, groqKey);
}

/** Second look: a product whose page left a criterion open, with no quoted "no", gets one more page
 *  from its own site, and both screens answer again on the open criteria only. */
async function secondLook(run: Run, update: Update, addCalls: (c: CallRow[]) => void, log: (s: string) => void, groqKey?: string) {
  const need = run.candidates.filter((c) => openCriteria(c, run.criteria).length > 0);
  for (let i = 0; i < need.length; i += 5) {
    const items = need.slice(i, i + 5);
    log(`Second look: reading another page for ${i + 1}-${Math.min(i + 5, need.length)} of ${need.length} products their first page didn't settle`);
    const { result } = await withRefill(() => post<{ pages: { id: string; page: Candidate["page"] }[] }>("/api/read",
      { items: items.map((c) => ({ id: c.id, name: c.name, url: c.url, hits: [], second: secondUrls(c) })) }), log);
    const open = new Map(items.map((c) => [c.id, openCriteria(c, run.criteria)]));
    const put = (c: Candidate) => {
      const p = result.pages.find((x) => x.id === c.id)?.page;
      return p && open.has(c.id) ? { ...c, second: { page: p, criteria: open.get(c.id)! } } : c;
    };
    update((r) => ({ ...r, candidates: r.candidates.map(put) }));
    run = { ...run, candidates: run.candidates.map(put) };
  }
  const side = async (which: "A" | "B") => {
    const key = which === "A" ? "screenA" : "screenB";
    const todo = run.candidates.filter((c) => c.second?.page.ok && !c.second.screened?.[which]);
    // products with the same open criteria are screened together, on those criteria only
    const groups = new Map<string, Candidate[]>();
    for (const c of todo) groups.set(c.second!.criteria.join(","), [...(groups.get(c.second!.criteria.join(",")) ?? []), c]);
    for (const [ids, group] of groups) {
      const criteria = run.criteria.filter((cr) => ids.split(",").includes(cr.id));
      for (let i = 0; i < group.length; i += SCREEN_BATCH) {
        const batch = group.slice(i, i + SCREEN_BATCH);
        log(`Second look, screen ${which}: ${batch.map((c) => c.name).join(", ")}`);
        const { result, calls } = await withRefill(() => post<{ screens: Record<string, Candidate["screenA"]> }>(
          "/api/screen", { which, product: run.product, criteria, candidates: batch.map((c) => ({ ...c, url: c.second!.page.url, page: c.second!.page })) }, groqKey), log);
        addCalls(calls);
        const done = new Set(batch.map((c) => c.id));
        const put = (c: Candidate) => (done.has(c.id) && c.second
          ? { ...c, [key]: mergeSecond(c[key], result.screens[c.id], c.second.page.url), second: { ...c.second, screened: { ...c.second.screened, [which]: true } } }
          : c);
        update((r) => ({ ...r, candidates: r.candidates.map(put) }));
        run = { ...run, candidates: run.candidates.map(put) };
      }
    }
  };
  await Promise.all([side("A"), side("B")]);
}

/** Re-screens every read candidate on one edited criterion only, on both screens. */
export async function rescreenCriterion(run: Run, criterionId: string, update: Update, log: (s: string) => void, groqKey?: string) {
  const crit = run.criteria.filter((c) => c.id === criterionId);
  const todo = run.candidates.filter((c) => c.page?.ok);
  const side = async (which: "A" | "B") => {
    const key = which === "A" ? "screenA" : "screenB";
    for (let i = 0; i < todo.length; i += SCREEN_BATCH) {
      const batch = todo.slice(i, i + SCREEN_BATCH);
      log(`Re-screening ${crit[0]?.id} (${which}): ${Math.min(i + SCREEN_BATCH, todo.length)} of ${todo.length}`);
      const { result, calls } = await withRefill(() => post<{ screens: Record<string, Candidate["screenA"]> }>(
        "/api/screen", { which, product: run.product, criteria: crit, candidates: batch }, groqKey), log);
      update((r) => ({
        ...r, calls: [...r.calls, ...(calls ?? [])],
        candidates: r.candidates.map((c) => {
          const s = result.screens[c.id];
          const old = c[key];
          if (!s || !old) return c;
          const judgements = [...old.judgements.filter((j) => j.criterionId !== criterionId), ...s.judgements];
          return { ...c, [key]: { ...old, judgements } };
        }),
      }));
    }
  };
  await Promise.all([side("A"), side("B")]);
}
