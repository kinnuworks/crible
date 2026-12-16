// The run as the browser keeps it. Pure functions only, shared by the UI and tests.
import { agreementStats, bootstrapInterval, type Pair } from "./agreement";
import type { Answer, Candidate, Criterion, SourceHit } from "./types";

export type FounderLabel = Record<string, Answer>; // criterionId -> answer
export type CallRow = { provider: string; model: string; family: string; purpose: string; promptTokens: number; completionTokens: number; ok: boolean };
export type Revision = { at: string; criterionId: string; from: string; to: string; reason: string };
export type Pick = "closest" | "substitute" | "";

export type Run = {
  id: string; createdAt: string; savedNote?: string;
  product: string; known: string[];
  criteria: Criterion[]; lockedAt?: string; criteriaHash?: string; revisions: Revision[];
  queries: string[]; searchLog: string[]; hits: SourceHit[];
  candidates: Candidate[];
  recalled?: boolean; // the model-memory leads and the founder's own rivals are in
  extracted?: number; // search results already turned into candidates
  sitesLooked?: boolean; // the site lookup for products named without a link is done
  blind: { sample: string[]; labels: Record<string, FounderLabel>; startedAt?: string; revealedAt?: string };
  agentStartedAt?: string; agentFinishedAt?: string;
  picks: Record<string, Pick>; pickWhy?: Record<string, string>; statusQuo: string;
  /** the founder's final call where they and the agent split, keyed "candidateId:criterionId", with a reason */
  settled?: Record<string, { answer: Answer; why: string; at: string; agent: Answer }>;
  /** products the founder screened the old way (opening the site themselves), timed, to measure "before" */
  stopwatch?: { id: string; startedAt: string; finishedAt?: string; labels?: Record<string, Answer> }[];
  calls: CallRow[];
  stage: "setup" | "running" | "blind" | "reveal" | "results";
};

export function newRun(): Run {
  return {
    id: Math.random().toString(36).slice(2, 10), createdAt: new Date().toISOString(),
    product: "", known: [], criteria: [], revisions: [], queries: [], searchLog: [], hits: [], candidates: [],
    blind: { sample: [], labels: {} }, picks: {}, statusQuo: "", calls: [], stage: "setup",
  };
}

export async function hashCriteria(criteria: Criterion[], at: string): Promise<string> {
  const data = new TextEncoder().encode(JSON.stringify({ criteria, at }));
  const buf = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The agent's answer per criterion: both screens must agree on yes or no, otherwise unclear. */
export function agentAnswer(c: Candidate, criterionId: string): Answer {
  const a = c.screenA?.judgements.find((j) => j.criterionId === criterionId)?.answer ?? "unclear";
  const b = c.screenB?.judgements.find((j) => j.criterionId === criterionId)?.answer ?? "unclear";
  if (a === b) return a;
  if (a === "no" || b === "no") return a === "yes" || b === "yes" ? "unclear" : "no";
  return "unclear";
}

export type Verdict = "include" | "exclude" | "split" | "not read";

/** Final verdict: the founder's labels win where they exist; otherwise both screens must agree. */
export function verdict(run: Run, c: Candidate): Verdict {
  if (!c.page?.ok) return "not read";
  const fl = run.blind.labels[c.id];
  const answers = run.criteria.map((cr) => run.settled?.[`${c.id}:${cr.id}`]?.answer
    ?? (fl?.[cr.id] && fl[cr.id] !== "unclear" ? fl[cr.id] : agentAnswer(c, cr.id)));
  if (answers.some((a) => a === "no")) return "exclude";
  if (answers.every((a) => a === "yes")) return "include";
  return "split";
}

/** Evenly spread sample across the agent's decisions, so the founder sees includes, excludes and unclear ones. */
export function drawSample(run: Run, size = 15, seed = 7): string[] {
  const read = run.candidates.filter((c) => c.page?.ok && c.screenA && c.screenB);
  let s = seed;
  const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const groups = new Map<string, string[]>();
  for (const c of read) {
    const k = verdict({ ...run, blind: { sample: [], labels: {} } }, c);
    groups.set(k, [...(groups.get(k) ?? []), c.id]);
  }
  for (const g of groups.values()) g.sort(() => rand() - 0.5);
  const out: string[] = [];
  while (out.length < Math.min(size, read.length)) {
    for (const g of groups.values()) if (g.length && out.length < size) out.push(g.shift()!);
  }
  return out.sort(() => rand() - 0.5);
}

export type CriterionAgreement = {
  criterion: Criterion; n: number; raw: number; kappa: number; ac1: number; ci: [number, number];
  splits: { candidate: Candidate; founder: Answer; agent: Answer }[];
};

/** Founder vs agent, per criterion, on the blind sample. Only items where both said yes or no count;
 *  'can't tell' on either side is listed but not scored. */
export function agreementByCriterion(run: Run): CriterionAgreement[] {
  return run.criteria.map((cr) => {
    const pairs: Pair[] = [];
    const splits: CriterionAgreement["splits"] = [];
    for (const id of run.blind.sample) {
      const c = run.candidates.find((x) => x.id === id);
      const f = run.blind.labels[id]?.[cr.id];
      if (!c || !f) continue;
      const a = agentAnswer(c, cr.id);
      if (f !== "unclear" && a !== "unclear") pairs.push([f === "yes", a === "yes"]);
      if (f !== a) splits.push({ candidate: c, founder: f, agent: a });
    }
    const st = agreementStats(pairs);
    return { criterion: cr, n: st.n, raw: st.raw, kappa: st.kappa, ac1: st.ac1, ci: bootstrapInterval(pairs, (p) => agreementStats(p).raw), splits };
  });
}

export function funnel(run: Run) {
  const read = run.candidates.filter((c) => c.page?.ok);
  const v = read.map((c) => verdict(run, c));
  return {
    pages: run.hits.length, candidates: run.candidates.length, read: read.length,
    include: v.filter((x) => x === "include").length, split: v.filter((x) => x === "split").length, exclude: v.filter((x) => x === "exclude").length,
  };
}

export function budget(run: Run) {
  const ok = run.calls.filter((c) => c.ok);
  return { calls: ok.length, refused: run.calls.length - ok.length, tokens: ok.reduce((s, c) => s + c.promptTokens + c.completionTokens, 0), models: [...new Set(ok.map((c) => `${c.model} (${c.family})`))] };
}

function timeLines(run: Run): string[] {
  const t = timeSaved(run);
  if (isNaN(t.founderMinutes)) return [];
  const r = (x: number) => (isNaN(x) ? "?" : Math.round(x * 10) / 10);
  const src = t.manualSource === "yours" ? `your own average over ${t.timedProducts} product(s) screened the old way in this run`
    : "the published screening time from SWAR-1 (Devane et al., 2014), an estimate, not a timing of you";
  return [`Time: you spent ${r(t.founderMinutes)} min on the blind check; the agent worked ${r(t.agentMinutes)} min. By hand, ${t.read} products at ${r(t.manualPerProduct)} min each (${src}) is about ${r(t.manualMinutes)} min.`, ""];
}

export function toMarkdown(run: Run): string {
  const f = funnel(run);
  const lines = [
    `# Competitor landscape: ${run.product}`, "",
    `Criteria (locked ${run.lockedAt ?? "?"}, sha256 ${run.criteriaHash?.slice(0, 12) ?? "?"}):`,
    ...run.criteria.map((c) => `- ${c.id}: ${c.text}`), "",
    `Found ${f.pages} pages, ${f.candidates} candidate products, read ${f.read} sites. Included ${f.include}, excluded ${f.exclude}, split ${f.split}.`, "",
    ...timeLines(run),
    "| Product | Verdict | Pick | Evidence |", "|---|---|---|---|",
  ];
  for (const c of run.candidates.filter((x) => x.page?.ok)) {
    const ev = run.criteria.map((cr) => {
      const q = c.screenA?.judgements.find((j) => j.criterionId === cr.id && j.quoteOk)?.quote ?? c.screenB?.judgements.find((j) => j.criterionId === cr.id && j.quoteOk)?.quote ?? "";
      return q ? `${cr.id}: "${q.replace(/\|/g, "/").slice(0, 140)}"` : "";
    }).filter(Boolean).join("<br>");
    lines.push(`| [${mdText(c.name)}](${c.url}) | ${verdict(run, c)} | ${mdText(run.picks[c.id] ?? "")} | ${ev} |`);
  }
  const settled = Object.entries(run.settled ?? {});
  if (settled.length) {
    lines.push("", "## Your calls where you and the agent split", "");
    for (const [k, v] of settled) {
      const [cid, crid] = k.split(":");
      const name = run.candidates.find((c) => c.id === cid)?.name ?? cid;
      lines.push(`- ${name}, ${crid}: ${v.answer} (the agent said ${v.agent})${v.why ? `. Why: ${v.why}` : ". No reason given"}`);
    }
  }
  const picked = run.candidates.filter((c) => run.picks[c.id]);
  if (picked.length) {
    lines.push("", "## Your picks", "");
    for (const c of picked) lines.push(`- ${c.name}: ${run.picks[c.id]}${run.pickWhy?.[c.id] ? `. Why: ${run.pickWhy[c.id]}` : ""}`);
  }
  if (run.statusQuo) lines.push("", `Status quo (what customers do today instead): ${run.statusQuo}`);
  return lines.join("\n");
}

/** Text from third-party pages, safe inside a Markdown table cell or link label. */
function mdText(s: string): string {
  return s.replace(/[\r\n]+/g, " ").replace(/[\\[\]()<>|`*_]/g, (ch) => `\\${ch}`);
}

export function toCSV(run: Run): string {
  // a cell that starts like a formula is prefixed with ' so a spreadsheet shows it as text
  const esc = (s: string) => `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
  const head = ["product", "url", "verdict", "pick", "pick_why", ...run.criteria.flatMap((c) => [`${c.id}_agent`, `${c.id}_quote`])];
  const rows = run.candidates.filter((c) => c.page?.ok).map((c) => [
    c.name, c.url, verdict(run, c), run.picks[c.id] ?? "", run.pickWhy?.[c.id] ?? "",
    ...run.criteria.flatMap((cr) => [agentAnswer(c, cr.id), c.screenA?.judgements.find((j) => j.criterionId === cr.id && j.quoteOk)?.quote ?? ""]),
  ]);
  return [head, ...rows].map((r) => r.map((x) => esc(String(x))).join(",")).join("\n");
}

/** Minutes per record to screen by hand, measured for citation screening (SWAR-1, Devane et al., Cochrane Colloquium 2014). */
export const MANUAL_MIN_PER_RECORD = 1.2;

/** The founder's measured time on the blind check against reading every product by hand. An estimate, labelled as one. */
export function timeSaved(run: Run) {
  const read = run.candidates.filter((c) => c.page?.ok).length;
  const mins = (a?: string, b?: string) => (a && b ? Math.max(0, (Date.parse(b) - Date.parse(a)) / 60000) : NaN);
  const founder = mins(run.blind.startedAt, run.blind.revealedAt);
  const agent = mins(run.agentStartedAt, run.agentFinishedAt);
  // the founder's own timing of the old way wins over the study figure whenever they timed at least one product
  const timed = (run.stopwatch ?? []).map((s) => mins(s.startedAt, s.finishedAt)).filter((x) => !isNaN(x));
  const perProduct = timed.length ? timed.reduce((a, b) => a + b, 0) / timed.length : MANUAL_MIN_PER_RECORD;
  const manual = read * perProduct;
  return { read, founderMinutes: founder, agentMinutes: agent, manualMinutes: manual, savedMinutes: manual - founder,
    manualPerProduct: perProduct, manualSource: (timed.length ? "yours" : "study") as "yours" | "study", timedProducts: timed.length };
}

/** What the first screen says about a saved run: the agent's time and model use from its own log, and the
 *  time reading by hand would take at the per-product figure timeSaved uses. */
export function introProof(run: Run) {
  const b = budget(run), t = timeSaved(run);
  return { calls: b.calls, tokens: b.tokens, agentMinutes: t.agentMinutes, read: t.read,
    manualMinutes: t.manualMinutes, manualPerProduct: t.manualPerProduct, manualSource: t.manualSource };
}

/** Products for the old-way stopwatch: read ones outside the blind sample, so the sample stays blind. */
export function pickStopwatch(run: Run, n: number): string[] {
  const pool = run.candidates.filter((c) => c.page?.ok && !run.blind.sample.includes(c.id));
  return pool.slice(0, n).map((c) => c.id);
}

export type ScreenView = { answer: Answer; quote: string };

/** What each of the two models said on one criterion, for showing side by side. */
export function screensOn(c: Candidate, criterionId: string): { a: ScreenView; b: ScreenView; why: "agree" | "models split" | "page silent" } {
  const get = (s?: Candidate["screenA"]): ScreenView => {
    const j = s?.judgements.find((x) => x.criterionId === criterionId);
    return { answer: j?.answer ?? "unclear", quote: j?.quoteOk ? j.quote : "" };
  };
  const a = get(c.screenA), b = get(c.screenB);
  const why = a.answer === b.answer ? (a.answer === "unclear" ? "page silent" : "agree") : "models split";
  return { a, b, why };
}

/** The reason shown next to a verdict: for an exclusion, the first criterion answered "no" and its quote. */
export function reasonFor(run: Run, c: Candidate): { criterionId: string; quote: string; byFounder: boolean } | null {
  for (const cr of run.criteria) {
    const f = run.blind.labels[c.id]?.[cr.id];
    if (f === "no") return { criterionId: cr.id, quote: "", byFounder: true };
    if (!f || f === "unclear") {
      if (agentAnswer(c, cr.id) === "no") {
        const s = screensOn(c, cr.id);
        return { criterionId: cr.id, quote: s.a.quote || s.b.quote, byFounder: false };
      }
    }
  }
  return null;
}
