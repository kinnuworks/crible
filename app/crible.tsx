"use client";
import { vagueWords } from "@/lib/vague";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  agentAnswer, agreementByCriterion, budget, drawSample, funnel, hashCriteria, introProof, newRun, reasonFor, screensOn, timeSaved, pickStopwatch, toCSV, toMarkdown, verdict,
  type Run,
} from "@/lib/run";
import type { Answer, Candidate } from "@/lib/types";
import { Paused, advance, rescreenCriterion, suggestCriteria } from "./orchestrate";
import { excerptFor } from "@/lib/excerpt";

const STORE = "crible-run";
const QUOTA_MESSAGE = "Paused: the free model quota is used up for now. Wait a few minutes, or add your own free Groq key.";

function download(name: string, text: string, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
}

const pct = (x: number) => (isNaN(x) ? "–" : `${Math.round(x * 100)}%`);

export type Intro = { product: string; pages: number; candidates: number; read: number; include?: number; split?: number; note: string; proof?: ReturnType<typeof introProof> };

export default function Crible({ intro }: { intro?: Intro }) {
  const [run, setRun] = useState<Run | null>(null);
  const [saved, setSaved] = useState<Run | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [groqKey, setGroqKey] = useState("");
  const running = useRef(false);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const raw = localStorage.getItem(STORE);
    // ?state= opens one screen directly, for design checks: setup, loading, running, error or result
    const state = q.get("state");
    let cancelled = false;
    // the run lives in localStorage, which only exists after mount, so it is loaded here once
    (async () => {
      const example: Run | null = await fetch("/runs/example.json").then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (cancelled) return;
      setSaved(example);
      if (state === "loading") return;
      if (state === "setup" || q.get("new") === "1") setRun(newRun());
      else if (state === "result" && example) setRun({ ...structuredClone(example), stage: "results" });
      else if (state === "running" && example) setRun({ ...structuredClone(example), stage: "running", savedNote: undefined });
      else if (raw && q.get("saved") !== "1" && !state) setRun(JSON.parse(raw));
      else if (example) setRun(structuredClone(example));
      else setRun(newRun());
      if (state === "error") setError(QUOTA_MESSAGE);
    })();
    return () => { cancelled = true; };
  }, []);

  const update = useCallback((fn: (r: Run) => Run) => {
    setRun((r) => {
      if (!r) return r;
      const next = fn(r);
      if (!next.savedNote) localStorage.setItem(STORE, JSON.stringify(next));
      return next;
    });
  }, []);

  if (!run) {
    // the saved run is a large file; its summary comes with the page so the first screen is never empty
    return (
      <div className="cr-shell">
        <main className="cr-page">
          <div className="cr-top">
            <Head />
            {intro ? <SavedIntro intro={intro} /> : null}
          </div>
          <p className="cr-status" aria-live="polite"><span className="cr-spinner" aria-hidden="true" />Loading the saved run…</p>
        </main>
      </div>
    );
  }

  const go = async (fn: () => Promise<void>) => {
    if (running.current) return; // one step loop at a time, even if a button or effect fires twice
    running.current = true;
    setBusy(true); setError("");
    try { await fn(); setStatus(""); }
    catch (e) { setError(e instanceof Paused ? `Paused: ${e.message}` : String(e)); }
    finally { running.current = false; setBusy(false); }
  };

  return (
    <div className="cr-shell" data-stage={run.stage}>
      <main className="cr-page">
        <div className="cr-top">
        {/* on the saved run the intro already offers both ways in, so the header stays bare there */}
        {run.savedNote ? <Head /> : (
          <Head>
            <button className="cr-link" onClick={() => { localStorage.removeItem(STORE); setRun(newRun()); }}>Start a new run</button>
            {saved && <button className="cr-link" onClick={() => setRun(structuredClone(saved))}>Open the saved example</button>}
          </Head>
        )}
        {run.savedNote && (() => {
          const f = funnel(run);
          return <SavedIntro intro={{ product: run.product, pages: f.pages, candidates: f.candidates, read: f.read, include: f.include, split: f.split, note: run.savedNote, proof: introProof(run) }}
            onNew={() => { localStorage.removeItem(STORE); setRun(newRun()); }} />;
        })()}
        </div>
        {run.savedNote && run.stage === "blind" && <p className="cr-steps__label">Saved run: the agent already did steps 1 and 2. You start at step 3.</p>}
        <Steps stage={run.stage} />
        {error && <p className="cr-alert" role="alert">{error}</p>}
        {status && <p className="cr-status" aria-live="polite"><span className="cr-spinner" aria-hidden="true" />{status}</p>}

        {run.stage === "setup" && <Setup run={run} update={update} busy={busy} groqKey={groqKey} go={go} setStatus={setStatus} />}
        {run.stage === "running" && (
          <Running run={run} busy={busy} groqKey={groqKey} setGroqKey={setGroqKey}
            onGo={() => go(async () => {
              if (!run.agentStartedAt) update((r) => ({ ...r, agentStartedAt: new Date().toISOString() }));
              await advance(run, update, setStatus, groqKey || undefined);
              update((r) => ({ ...r, stage: "blind", agentFinishedAt: new Date().toISOString(), blind: { ...r.blind, sample: r.blind.sample.length ? r.blind.sample : drawSample(r) } }));
            })} />
        )}
        {run.stage === "blind" && <Stopwatch run={run} update={update} />}
        {run.stage === "blind" && <Blind run={run} update={update} />}
        {run.stage === "reveal" && (
          <Reveal run={run} update={update} busy={busy}
            onRescreen={(cid) => go(() => rescreenCriterion(run, cid, update, setStatus, groqKey || undefined))} />
        )}
        {run.stage === "results" && <Results run={run} update={update} />}
        <Budget run={run} />
      </main>
    </div>
  );
}

function Head({ children }: { children?: React.ReactNode }) {
  return (
    <header className="cr-head">
      <div className="cr-brand">
        <h1>Crible</h1>
        <p>Find every competitor. You decide which ones count.</p>
      </div>
      {children && <nav className="cr-nav">{children}</nav>}
    </header>
  );
}

function Steps({ stage }: { stage: Run["stage"] }) {
  const steps: [Run["stage"], string][] = [["setup", "1. Your criteria"], ["running", "2. Find and read"], ["blind", "3. You screen blind"], ["reveal", "4. Where you split"], ["results", "5. Your landscape"]];
  const now = steps.findIndex(([s]) => s === stage);
  return (
    <ol className="cr-steps" aria-label="Steps">
      {steps.map(([s, label], i) => (
        <li key={s} data-state={i === now ? "now" : i < now ? "done" : "next"} aria-current={i === now ? "step" : undefined}>{label}</li>
      ))}
    </ol>
  );
}

function Setup({ run, update, busy, groqKey, go, setStatus }: {
  run: Run; update: (fn: (r: Run) => Run) => void; busy: boolean; groqKey: string;
  go: (fn: () => Promise<void>) => Promise<void>; setStatus: (s: string) => void;
}) {
  const [known, setKnown] = useState(run.known.join(", "));
  const crit = run.criteria.length ? run.criteria : [];
  const setCrit = (i: number, text: string) => update((r) => {
    const c = [...r.criteria]; c[i] = { ...c[i], text }; return { ...r, criteria: c };
  });
  const ready = run.product.trim().length >= 10 && crit.filter((c) => c.text.trim()).length >= 2;
  return (
    <section className="cr-stage cr-window">
      <label className="cr-field">
        <span className="cr-field__label">What does your product do, and for whom?</span>
        <textarea className="ui-textarea" rows={2} value={run.product}
          placeholder="An AI note-taker for B2B sales calls that fills in the CRM after each call"
          onChange={(e) => update((r) => ({ ...r, product: e.target.value }))} />
      </label>
      <label className="cr-field">
        <span className="cr-field__label">Competitors you already know (comma separated)</span>
        <input className="ui-input" value={known} placeholder="Gong, Otter"
          onChange={(e) => setKnown(e.target.value)}
          onBlur={() => update((r) => ({ ...r, known: known.split(",").map((s) => s.trim()).filter(Boolean) }))} />
      </label>
      <div className="cr-criteria">
        <p className="cr-field__label">What counts as a competitor? Write it before you see any result.</p>
        <p className="cr-note">Each product will be checked against every line, with a quote from its own site. These lines are locked when you start, and any later change is logged.</p>
        <ol className="cr-crit-list">
          {crit.map((c, i) => (
            <li key={c.id} className="cr-crit-edit">
              <div className="cr-crit-edit__row">
                <span className="cr-tag">{c.id}</span>
                <input className="ui-input" aria-label={`Criterion ${c.id}`} value={c.text} onChange={(e) => setCrit(i, e.target.value)} />
                <button className="cr-link" onClick={() => update((r) => ({ ...r, criteria: r.criteria.filter((x) => x.id !== c.id) }))}>remove</button>
              </div>
              {vagueWords(c.text).map((v) => (
                <p key={v.word} className="cr-hint">&ldquo;{v.word}&rdquo;: {v.hint}. You and the agent may read it differently.</p>
              ))}
            </li>
          ))}
        </ol>
        <div className="cr-actions">
          <button className="cr-link" disabled={crit.length >= 5}
            onClick={() => update((r) => ({ ...r, criteria: [...r.criteria, { id: `c${(r.criteria.length ? Math.max(...r.criteria.map((x) => Number(x.id.slice(1)))) : 0) + 1}`, text: "" }] }))}>
            Add a criterion</button>
          <button className="cr-link" disabled={busy || run.product.trim().length < 10}
            onClick={() => go(async () => {
              setStatus("Suggesting a starter set");
              const { result } = await suggestCriteria(run.product, groqKey || undefined);
              update((r) => ({ ...r, criteria: result.criteria.map((t, i) => ({ id: `c${i + 1}`, text: t })) }));
            })}>Suggest a starter set (you edit it)</button>
        </div>
      </div>
      <div className="cr-actions">
        <button className="ui-btn" disabled={!ready || busy}
          onClick={async () => {
            const at = new Date().toISOString();
            const criteria = run.criteria.filter((c) => c.text.trim()).map((c) => ({ ...c, text: c.text.trim() }));
            const h = await hashCriteria(criteria, at);
            update((r) => ({ ...r, known: known.split(",").map((s) => s.trim()).filter(Boolean), criteria, lockedAt: at, criteriaHash: h, stage: "running" }));
          }}>Lock my criteria and start</button>
      </div>
    </section>
  );
}

function Running({ run, busy, onGo, groqKey, setGroqKey }: { run: Run; busy: boolean; onGo: () => void; groqKey: string; setGroqKey: (s: string) => void }) {
  const read = run.candidates.filter((c) => c.page).length;
  const a = run.candidates.filter((c) => c.screenA).length, b = run.candidates.filter((c) => c.screenB).length;
  const ok = run.candidates.filter((c) => c.page?.ok).length;
  useEffect(() => { if (!busy && run.queries.length === 0) onGo(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="cr-stage cr-window">
      <p className="cr-lock">Criteria locked {run.lockedAt?.replace("T", " ").slice(0, 16)} UTC · fingerprint <code>{run.criteriaHash?.slice(0, 12)}</code></p>
      <ul className="cr-stats">
        <Stat label="Search queries" value={run.queries.length} />
        <Stat label="Pages found" value={run.hits.length} />
        <Stat label="Candidate products" value={run.candidates.length} />
        <Stat label="Sites read" value={`${read} / ${run.candidates.length}`} />
        <Stat label="Screened (A / B)" value={`${a} / ${b} of ${ok}`} />
      </ul>
      <p className="cr-note">Free models share small per-minute limits, so a run takes a few minutes. If it pauses, press Resume: nothing found so far is lost.</p>
      <FoundSoFar run={run} />
      <div className="cr-actions">
        <button className="ui-btn" disabled={busy} onClick={onGo}>{busy ? "Working…" : "Resume"}</button>
        <label className="cr-key">Your own free Groq key (optional, used for this run only, never stored):
          <input className="ui-input" type="password" value={groqKey} onChange={(e) => setGroqKey(e.target.value)} placeholder="gsk_…" />
        </label>
      </div>
    </section>
  );
}

/** The products found so far, in the order they will be read, so the founder has a list to look at
 *  within the first minute and can see where each name came from before any screen has run. */
function FoundSoFar({ run }: { run: Run }) {
  if (!run.candidates.length) return null;
  const source = (c: Candidate) => c.fromFounder || c.hits.some((h) => h.via === "founder") ? "named by you"
    : c.hits.some((h) => h.via !== "model") ? (c.hits.some((h) => h.via === "model") ? "found in search, also named from memory" : "found in search")
    : "named by an AI model from memory, not yet checked";
  const status = (c: Candidate) => c.screenA && c.screenB ? "screened by both models"
    : c.page ? (c.page.ok ? (c.page.kind === "snippets" ? "site unreadable, search snippets used" : "site read") : "site not read") : "reading soon";
  return (
    <div id="found" className="cr-found">
      <h3 className="cr-found__head">Found so far: {run.candidates.length} products</h3>
      <ol className="cr-found__list">
        {run.candidates.slice(0, 60).map((c) => (
          <li key={c.id} className="cr-found__item">
            <span className="cr-found__name">{c.name}</span>
            {c.domain && <span className="cr-found__domain">{c.domain}</span>}
            <span className="cr-found__tag">{source(c)} · {status(c)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return <li className="cr-stat"><span className="cr-stat__value">{value}</span><span className="cr-stat__label">{label}</span></li>;
}

const STOP = new Set(["with", "that", "this", "from", "their", "they", "for", "and", "the", "product", "products", "designed", "currently", "available", "sold", "used", "uses", "which", "your", "have", "into"]);
function relevant(line: string, criteria: string[]): boolean {
  const words = criteria.flatMap((t) => t.toLowerCase().match(/[a-z][a-z0-9-]{3,}/g) ?? []).filter((w) => !STOP.has(w));
  const l = line.toLowerCase();
  return words.some((w) => l.includes(w.replace(/s$/, "")));
}

function Evidence({ c, criteria }: { c: Candidate; criteria: string[] }) {
  // the same excerpt both screens were given: the page's opening lines plus the lines about the criteria
  const text = useMemo(() => excerptFor(c.page?.text ?? "", criteria), [c.page?.text, criteria]);
  return (
    <div className="cr-evidence">
      <p className="cr-evidence__head">
        {c.page?.kind === "snippets" ? "The site couldn't be read; these are search snippets about it." : "The excerpt of the site both models read."}
      </p>
      {!!c.page?.injected?.length && (
        <p className="cr-evidence__warn" title={c.page.injected.join("\n")}>
          This page had {c.page.injected.length} line{c.page.injected.length > 1 ? "s" : ""} addressed to AI models. They were removed before either model read it.
        </p>
      )}
      <div className="cr-evidence__text">
        {text.split("\n").map((line, k) => (
          <span key={k} className={relevant(line, criteria) ? "cr-hit" : undefined}>{line || " "}</span>
        ))}
      </div>
      <p className="cr-evidence__foot"><span className="cr-hit cr-hit--key">Shaded lines</span> mention words from your criteria.</p>
      {c.second?.page.ok && <SecondLook c={c} criteria={criteria} />}
    </div>
  );
}

const pagePath = (u: string) => { try { const x = new URL(u); return x.hostname.replace(/^www\./, "") + (x.pathname === "/" ? "" : x.pathname); } catch { return u; } };

/** The second look: the first page left some criteria open, so the agent read one more page from
 *  the product's own site and asked both screens again about those criteria only. */
function SecondLook({ c, criteria }: { c: Candidate; criteria: string[] }) {
  const second = c.second!;
  const text = useMemo(() => excerptFor(second.page.text, criteria), [second.page.text, criteria]);
  const settled = [c.screenA, c.screenB].flatMap((s) => s?.judgements.filter((j) => j.source === second.page.url) ?? []);
  return (
    <div className="cr-second">
      <p className="cr-evidence__head">
        Second look: the first page left {second.criteria.join(", ")} open, so the agent read{" "}
        <a href={second.page.url} target="_blank" rel="noreferrer">{pagePath(second.page.url)}</a> from the same site and asked both models again about {second.criteria.length > 1 ? "those criteria" : "that criterion"} only.
        {" "}{(() => {
          const n = new Set(settled.map((j) => j.criterionId)).size, one = second.criteria.length === 1;
          if (!n) return one ? "This page didn't settle it either, so it stays open." : "This page didn't settle them either, so they stay open.";
          return one ? "A quote from this page settled it." : `A quote from this page settled ${n} of the ${second.criteria.length}.`;
        })()}
      </p>
      <div className="cr-evidence__text">
        {text.split("\n").map((line, k) => (
          <span key={k} className={relevant(line, criteria) ? "cr-hit" : undefined}>{line || " "}</span>
        ))}
      </div>
    </div>
  );
}

function AnswerButtons({ value, onPick }: { value?: Answer; onPick: (a: Answer) => void }) {
  return (
    <>
      {(["yes", "no", "unclear"] as Answer[]).map((a) => (
        <button key={a} onClick={() => onPick(a)} aria-pressed={value === a} data-answer={a} className="cr-choice">
          {a === "unclear" ? "can't tell" : a}</button>
      ))}
    </>
  );
}

function Blind({ run, update }: { run: Run; update: (fn: (r: Run) => Run) => void }) {
  const sample = run.blind.sample.map((id) => run.candidates.find((c) => c.id === id)).filter(Boolean) as Candidate[];
  const done = sample.filter((c) => run.criteria.every((cr) => run.blind.labels[c.id]?.[cr.id])).length;
  const [i, setI] = useState(0);
  // the founder's clock starts when the blind sample is first on screen
  useEffect(() => { if (!run.blind.startedAt) update((r) => ({ ...r, blind: { ...r.blind, startedAt: new Date().toISOString() } })); }, [run.blind.startedAt, update]);
  const c = sample[Math.min(i, sample.length - 1)];
  if (!c) return <p className="cr-note">No screened candidates to check.</p>;
  const set = (cid: string, a: Answer) => update((r) => ({ ...r, blind: { ...r.blind, labels: { ...r.blind.labels, [c.id]: { ...r.blind.labels[c.id], [cid]: a } } } }));
  const need = Math.min(10, sample.length);
  return (
    <section id="blind" className="cr-stage">
      <p className="cr-lede">Before you see what the agent decided, judge {sample.length} of the products yourself, from the same evidence it read. This shows you how far to trust its other answers, and where your own criteria are fuzzy.</p>
      <div className="cr-progress">
        <p className="cr-note">{done} of {sample.length} done · product {i + 1}</p>
        <div className="cr-progress__bar" role="presentation"><span style={{ width: `${(done / Math.max(1, sample.length)) * 100}%` }} /></div>
      </div>
      <article className="cr-window cr-card">
        <header className="cr-card__head">
          <h2>{c.name}</h2>
          <a href={c.url} target="_blank" rel="noreferrer">{c.domain || c.url}</a>
        </header>
        <div className="cr-card__body">
          <div className="cr-card__criteria">
            <p className="cr-note">Your criteria. Does this product meet each one, going only by the text on the right?</p>
            {run.criteria.map((cr) => (
              <div key={cr.id} className="flex flex-wrap items-center cr-answer-row">
                <span className="cr-answer-row__text"><span className="cr-tag">{cr.id}</span> {cr.text}</span>
                <AnswerButtons value={run.blind.labels[c.id]?.[cr.id]} onPick={(a) => set(cr.id, a)} />
              </div>
            ))}
          </div>
          <Evidence c={c} criteria={run.criteria.map((x) => x.text)} />
        </div>
      </article>
      <div className="cr-actions">
        <button className="ui-btn ui-btn--ghost" disabled={i === 0} onClick={() => setI(i - 1)}>Previous</button>
        <button className="ui-btn ui-btn--ghost" disabled={i >= sample.length - 1} onClick={() => setI(i + 1)}>Next</button>
        <button className="ui-btn cr-push" disabled={done < need}
          onClick={() => update((r) => ({ ...r, stage: "reveal", blind: { ...r.blind, revealedAt: new Date().toISOString() } }))}>
          Show me where we split {done < need ? `(${need - done} more)` : ""}</button>
      </div>
    </section>
  );
}

function AgreeBar({ raw, ci }: { raw: number; ci: [number, number] }) {
  if (isNaN(raw)) return null;
  const lo = isNaN(ci[0]) ? raw : ci[0], hi = isNaN(ci[1]) ? raw : ci[1];
  return (
    <div className="cr-agree" aria-hidden="true">
      <span className="cr-agree__band" style={{ left: `${lo * 100}%`, width: `${Math.max(0.5, (hi - lo) * 100)}%` }} />
      <span className="cr-agree__fill" style={{ width: `${raw * 100}%` }} />
    </div>
  );
}

function Reveal({ run, update, busy, onRescreen }: { run: Run; update: (fn: (r: Run) => Run) => void; busy: boolean; onRescreen: (cid: string) => void }) {
  const rows = useMemo(() => agreementByCriterion(run), [run]);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  return (
    <section className="cr-stage cr-reveal">
      <p className="cr-lede">Here is where you and the agent read the same evidence differently. A criterion with many splits is usually one the agent can&apos;t apply the way you mean it. Rewrite it, and only that criterion is checked again.</p>
      <p className="cr-legend"><span className="cr-agree cr-agree--key" aria-hidden="true"><span className="cr-agree__band" style={{ left: "55%", width: "35%" }} /><span className="cr-agree__fill" style={{ width: "72%" }} /></span>
        Dark bar: how often you agreed. Light band: its 95% interval.</p>
      {rows.map((r, k) => (
        <article key={r.criterion.id} className="cr-window cr-crit-card" style={{ "--i": k } as React.CSSProperties} data-splits={r.splits.length ? "yes" : "no"}>
          <header className="cr-crit-card__head">
            <h3><span className="cr-tag">{r.criterion.id}</span> {r.criterion.text}</h3>
            <span className="cr-crit-card__stats">agreed on {pct(r.raw)} of {r.n} (95% interval {pct(r.ci[0])}–{pct(r.ci[1])}) · AC1 {isNaN(r.ac1) ? "–" : r.ac1.toFixed(2)} · {r.splits.length} splits</span>
          </header>
          {!isNaN(r.raw) && (
            <div className="cr-agree-row">
              <b className="cr-agree__pct" aria-hidden="true">{pct(r.raw)}</b>
              <AgreeBar raw={r.raw} ci={r.ci} />
            </div>
          )}
          {r.n > 0 && r.n < 10 && <p className="cr-note">Few comparable answers, so this number is rough.</p>}
          {(() => {
            const opposite = r.splits.filter((s) => s.founder !== "unclear" && s.agent !== "unclear");
            const gaps = r.splits.filter((s) => !(s.founder !== "unclear" && s.agent !== "unclear"));
            const row = (s: (typeof r.splits)[number]) => {
              const v = screensOn(s.candidate, r.criterion.id);
              const quotes = ([["Model A", v.a, s.candidate.screenA], ["Model B", v.b, s.candidate.screenB]] as const).filter(([, x]) => x.quote);
              return (
                <li key={s.candidate.id} className="cr-split">
                  <p className="cr-split__line">
                    <b>{s.candidate.name}</b>: you said <b data-answer={s.founder}>{s.founder === "unclear" ? "can't tell" : s.founder}</b>, the agent said <b data-answer={s.agent}>{s.agent}</b>
                    {v.why === "models split" && <span className="cr-muted"> (its two models disagreed)</span>}
                    {v.why === "page silent" && s.agent === "unclear" && <span className="cr-muted"> (the page says nothing either way)</span>}
                  </p>
                  {quotes.length > 0 && (
                    <div className="cr-quotes">
                      {quotes.map(([label, sv, screen]) => {
                        const src = screen?.judgements.find((j) => j.criterionId === r.criterion.id)?.source;
                        return (
                          <blockquote key={label} className="cr-quote"><span className="cr-quote__who">{label} ({sv.answer})</span>“{sv.quote}”
                            {src && <a className="cr-quote__src" href={src} target="_blank" rel="noreferrer">from a second page: {pagePath(src)}</a>}
                          </blockquote>
                        );
                      })}
                    </div>
                  )}
                  <Settle run={run} update={update} candidateId={s.candidate.id} criterionId={r.criterion.id} agent={s.agent} />
                </li>
              );
            };
            return (
              <>
                {opposite.length > 0 && <p className="cr-group">You and the agent gave opposite answers ({opposite.length})</p>}
                <ul className="cr-split-list">{opposite.map(row)}</ul>
                {gaps.length > 0 && <p className="cr-group">One of you couldn&apos;t tell ({gaps.length})</p>}
                <ul className="cr-split-list">{gaps.map(row)}</ul>
              </>
            );
          })()}
          {editing === r.criterion.id ? (
            <div className="cr-rewrite">
              <input className="ui-input" aria-label={`New wording for ${r.criterion.id}`} value={draft} onChange={(e) => setDraft(e.target.value)} />
              <button className="ui-btn" disabled={busy || draft.trim().length < 5}
                onClick={() => {
                  const cid = r.criterion.id;
                  update((x) => ({
                    ...x,
                    revisions: [...x.revisions, { at: new Date().toISOString(), criterionId: cid, from: r.criterion.text, to: draft.trim(), reason: `${r.splits.length} splits in the blind check` }],
                    criteria: x.criteria.map((c) => (c.id === cid ? { ...c, text: draft.trim() } : c)),
                  }));
                  setEditing(null);
                  setTimeout(() => onRescreen(cid), 0);
                }}>Save and re-check this criterion</button>
            </div>
          ) : (
            <button className="cr-link" onClick={() => { setEditing(r.criterion.id); setDraft(r.criterion.text); }}>Rewrite this criterion</button>
          )}
        </article>
      ))}
      {run.revisions.length > 0 && (
        <details className="cr-log"><summary>Criteria changes ({run.revisions.length}), logged after the lock</summary>
          <ul>{run.revisions.map((v, i) => <li key={i}>{v.at.slice(0, 16)} {v.criterionId}: “{v.from}” → “{v.to}” ({v.reason})</li>)}</ul>
        </details>
      )}
      <div className="cr-actions">
        <button className="ui-btn" disabled={busy} onClick={() => update((r) => ({ ...r, stage: "results" }))}>See my landscape</button>
      </div>
    </section>
  );
}

function Results({ run, update }: { run: Run; update: (fn: (r: Run) => Run) => void }) {
  const f = funnel(run);
  const read = run.candidates.filter((c) => c.page?.ok);
  const order = { include: 0, split: 1, exclude: 2, "not read": 3 } as const;
  const sorted = [...read].sort((a, b) => order[verdict(run, a)] - order[verdict(run, b)]);
  const knownFound = run.known.map((k) => ({ k, hit: run.candidates.find((c) => c.name.toLowerCase().includes(k.toLowerCase())) }));
  const newIncluded = read.filter((c) => verdict(run, c) === "include" && !run.known.some((k) => c.name.toLowerCase().includes(k.toLowerCase())));
  return (
    <section className="cr-stage">
      <ol className="cr-funnel cr-funnel--result">
        <li><b>{f.pages}</b> search results</li>
        <li><b>{f.candidates}</b> different products found</li>
        <li><b>{f.read}</b> sites read</li>
        <li data-verdict="include"><b>{f.include}</b> meet all your criteria</li>
        <li data-verdict="split"><b>{f.split}</b> {f.split === 1 ? "needs" : "need"} your call</li>
        <li data-verdict="exclude"><b>{f.exclude}</b> excluded, each with a reason</li>
      </ol>
      <div className="cr-pair">
        <div className="cr-window cr-box"><b>You already knew:</b>{" "}
          {knownFound.length === 0 ? "none listed" : knownFound.map(({ k, hit }) => {
            if (!hit) return `${k} (no site found)`;
            const v = verdict(run, hit);
            const why = v === "exclude" ? reasonFor(run, hit) : null;
            return `${k} (${v === "include" ? "meets every criterion" : v === "exclude" ? `fails ${why?.criterionId ?? "a criterion"}` : v === "not read" ? "site not readable" : "needs your call"})`;
          }).join(", ")}
        </div>
        <div className="cr-window cr-box"><b>New to you, meeting every criterion:</b> {newIncluded.map((c) => c.name).join(", ") || "none"}</div>
      </div>
      <TimeLine run={run} />
      <p className="cr-lede">Mark the 1-3 closest rivals and any substitutes. That choice is yours; the table only shows the evidence.</p>
      <div className="ui-table-wrap cr-window">
        <table className="ui-table cr-table">
          <thead><tr><th>Product</th><th>Verdict</th>{run.criteria.map((c) => <th key={c.id} title={c.text}>{c.id}</th>)}<th>Your pick</th></tr></thead>
          <tbody>
            {sorted.map((c) => {
              const v = verdict(run, c);
              return (
                <tr key={c.id}>
                  <td><a href={c.url} target="_blank" rel="noreferrer">{c.name}</a>{c.page?.kind === "snippets" && <span className="cr-cell-note">from search snippets</span>}</td>
                  <td>
                    <span className="cr-verdict" data-verdict={v}>{v}</span>
                    {(() => {
                      const why = v === "exclude" ? reasonFor(run, c) : null;
                      if (!why) return null;
                      return <span className="cr-cell-note cr-cell-note--why">{why.byFounder ? `you said no to ${why.criterionId}` : `${why.criterionId}: “${why.quote}”`}</span>;
                    })()}
                  </td>
                  {run.criteria.map((cr) => {
                    const a = run.blind.labels[c.id]?.[cr.id] ?? agentAnswer(c, cr.id);
                    const q = c.screenA?.judgements.find((j) => j.criterionId === cr.id && j.quoteOk)?.quote || c.screenB?.judgements.find((j) => j.criterionId === cr.id && j.quoteOk)?.quote;
                    return <td key={cr.id} title={q ? `“${q}”` : "no quote"} data-answer={a}>{a}{run.blind.labels[c.id]?.[cr.id] ? " (you)" : ""}</td>;
                  })}
                  <td>
                    <select className="ui-select cr-pick" aria-label={`Your pick for ${c.name}`} value={run.picks[c.id] ?? ""} onChange={(e) => update((r) => ({ ...r, picks: { ...r.picks, [c.id]: e.target.value as Run["picks"][string] } }))}>
                      <option value="">–</option><option value="closest">closest rival</option><option value="substitute">substitute</option>
                    </select>
                    {run.picks[c.id] && (
                      <input className="ui-input cr-pick-why" placeholder="why?" value={run.pickWhy?.[c.id] ?? ""}
                        onChange={(e) => update((r) => ({ ...r, pickWhy: { ...r.pickWhy, [c.id]: e.target.value } }))} />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <label className="cr-field">
        <span className="cr-field__label">What do customers do today instead (the status quo)?</span>
        <input className="ui-input" value={run.statusQuo} onChange={(e) => update((r) => ({ ...r, statusQuo: e.target.value }))} placeholder="For example: a spreadsheet, an agency, or doing nothing" />
      </label>
      <div className="cr-actions">
        <button className="ui-btn" onClick={() => download("crible-landscape.md", toMarkdown(run), "text/markdown")}>Download Markdown</button>
        <button className="ui-btn ui-btn--ghost" onClick={() => download("crible-landscape.csv", toCSV(run), "text/csv")}>Download CSV</button>
        <button className="ui-btn ui-btn--ghost" onClick={() => download("crible-run.json", JSON.stringify(run, null, 1), "application/json")}>Download the full run</button>
      </div>
    </section>
  );
}

function Budget({ run }: { run: Run }) {
  const b = budget(run);
  if (!b.calls && !b.refused) return null;
  return (
    <footer className="cr-foot">
      This run: {b.calls} model calls, {b.tokens.toLocaleString()} tokens, all on free tiers ({b.models.join(", ")}). {b.refused} calls were refused by free-tier limits and retried or moved to another free model.
    </footer>
  );
}

function TimeLine({ run }: { run: Run }) {
  const t = timeSaved(run);
  if (isNaN(t.founderMinutes)) return null;
  const m = (x: number) => (isNaN(x) ? "–" : x < 1 ? `${Math.round(x * 60)} s` : `${Math.round(x)} min`);
  const per = t.manualPerProduct < 1 ? `${Math.round(t.manualPerProduct * 60)} s` : `${Math.round(t.manualPerProduct * 10) / 10} min`;
  return (
    <p className="cr-window cr-box cr-time">
      <b>Time:</b> you spent {m(t.founderMinutes)} on the blind check; the agent worked for {m(t.agentMinutes)} on its own.
      Reading and judging all {t.read} products by hand at {per} each would take about {m(t.manualMinutes)}.
      {t.manualSource === "yours" ? (
        <span className="cr-note cr-block">Measured on you: {per} per product is your own average over the {t.timedProducts} product{t.timedProducts > 1 ? "s" : ""} you screened the old way in this run.</span>
      ) : (
        <span className="cr-note cr-block">Estimate, not a measured saving: {per} per record is the measured screening time from a published systematic-review study (SWAR-1, Devane et al., Cochrane Colloquium 2014), not a timing of founders. Time two products the old way, before the blind check, to replace it with your own figure.</span>
      )}
    </p>
  );
}

function Stopwatch({ run, update }: { run: Run; update: (fn: (r: Run) => Run) => void }) {
  const [open, setOpen] = useState(false);
  const ids = useMemo(() => {
    const started = (run.stopwatch ?? []).map((s) => s.id);
    return [...started, ...pickStopwatch(run, 2).filter((id) => !started.includes(id))].slice(0, Math.max(2, started.length));
  }, [run]);
  const rows = run.stopwatch ?? [];
  const done = rows.filter((s) => s.finishedAt).length;
  if (!ids.length) return null;
  const start = (id: string) => update((r) => (r.stopwatch?.some((s) => s.id === id) ? r
    : { ...r, stopwatch: [...(r.stopwatch ?? []), { id, startedAt: new Date().toISOString(), labels: {} }] }));
  const set = (id: string, cid: string, a: Answer) => update((r) => ({
    ...r,
    stopwatch: (r.stopwatch ?? []).map((s) => {
      if (s.id !== id) return s;
      const labels = { ...s.labels, [cid]: a };
      const finished = r.criteria.every((cr) => labels[cr.id]);
      return { ...s, labels, finishedAt: finished ? (s.finishedAt ?? new Date().toISOString()) : undefined };
    }),
  }));
  return (
    <section id="stopwatch" className="cr-window cr-box cr-stopwatch">
      <div className="cr-stopwatch__head">
        <p><b>Optional, about 3 minutes:</b> screen {ids.length} products the old way, so the time saved is measured on you instead of estimated. {done ? `${done} of ${ids.length} timed.` : ""}</p>
        <button className="ui-btn ui-btn--ghost ui-btn--sm" onClick={() => setOpen(!open)}>{open ? "Hide" : "Time the old way"}</button>
      </div>
      {open && ids.map((id) => {
        const c = run.candidates.find((x) => x.id === id);
        const row = rows.find((s) => s.id === id);
        if (!c) return null;
        return (
          <div key={id} className="cr-stopwatch__item">
            <p>
              <b>{c.name}</b>{" "}
              {!row ? (
                <button className="ui-btn ui-btn--sm" onClick={() => { start(id); window.open(c.url, "_blank", "noopener"); }}>
                  Start the clock and open their site</button>
              ) : row.finishedAt ? (
                <span className="cr-muted">done in {Math.max(1, Math.round((Date.parse(row.finishedAt) - Date.parse(row.startedAt)) / 1000))} s</span>
              ) : (
                <a href={c.url} target="_blank" rel="noreferrer">their site (clock running)</a>
              )}
            </p>
            {row && !row.finishedAt && run.criteria.map((cr) => (
              <div key={cr.id} data-criterion={cr.id} className="cr-answer-row">
                <span className="cr-answer-row__text"><span className="cr-tag">{cr.id}</span> {cr.text}</span>
                <AnswerButtons value={row.labels?.[cr.id]} onPick={(a) => set(id, cr.id, a)} />
              </div>
            ))}
          </div>
        );
      })}
      <p className="cr-note">These two aren&apos;t in your blind sample, and your answers here don&apos;t count toward agreement. The clock stops when you&apos;ve answered every criterion.</p>
    </section>
  );
}

function SavedIntro({ intro, onNew }: { intro: Intro; onNew?: () => void }) {
  return (
    <section className="cr-intro">
      <div className="cr-intro__lead">
        <div className="cr-intro__art" aria-hidden="true" />
        <h2>Who else does <em className="cr-turn">what you do</em>?</h2>
      </div>
      <div className="cr-intro__copy">
        <p className="cr-lede">Crible reads every competing product&apos;s own site and checks it against your definition of a competitor, quoting the line behind each answer.</p>
        <p className="cr-why cr-why--long">Two AI models from different families check every product separately. When the two models disagree, Crible says so instead of picking one, and you make the call. Before you see their answers, you judge 15 products yourself, so you know how far to trust the rest. (A <i>crible</i> is a sieve in French.)</p>
        <p className="cr-why cr-why--short">Two AI models check every product, each quoting the site. When they disagree, you make the call.</p>
      </div>
      <div className="cr-intro__run">
        <p className="cr-note">This is a saved run for: <i>{intro.product}</i> ({intro.pages} search results)</p>
        <ol className="cr-funnel">
          <li><b>{intro.candidates}</b> products found</li>
          <li><b>{intro.read}</b> sites read by both models</li>
          {intro.proof && !isNaN(intro.proof.agentMinutes) && <li><b>{Math.round(intro.proof.agentMinutes * 10) / 10}</b> minutes of agent time (by hand ≈ {Math.round(intro.proof.manualMinutes)} min{intro.proof.manualSource === "study" ? ", est." : ""})</li>}
          {intro.include !== undefined && <li data-verdict="include"><b>{intro.include}</b> {intro.include === 1 ? "passes" : "pass"} every criterion</li>}
          {intro.split !== undefined && <li data-verdict="split"><b>{intro.split}</b> {intro.split === 1 ? "needs" : "need"} your call</li>}
        </ol>
        {intro.proof && !isNaN(intro.proof.agentMinutes) && (
          <p className="cr-note cr-proof">
            <b>Time:</b> The agent worked {Math.round(intro.proof.agentMinutes * 10) / 10} min, with {intro.proof.calls} calls to free models ({intro.proof.tokens.toLocaleString("en-US")} tokens).
            {" "}By hand: {intro.proof.read} sites × {intro.proof.manualPerProduct} min a site ≈ {Math.round(intro.proof.manualMinutes)} min
            {intro.proof.manualSource === "study" ? " (a published per-record screening time, an estimate, not a timing of you)." : " (your own timing)."}
          </p>
        )}
        <p className="cr-note">{intro.note}</p>
        <div className="cr-actions">
          <a href="#blind" className="ui-btn">Try the blind check on this run</a>
          <button className="ui-btn ui-btn--ghost" disabled={!onNew} onClick={onNew}>Start your own run</button>
        </div>
      </div>
    </section>
  );
}

function Settle({ run, update, candidateId, criterionId, agent }:
  { run: Run; update: (f: (r: Run) => Run) => void; candidateId: string; criterionId: string; agent: Answer }) {
  const key = `${candidateId}:${criterionId}`;
  const cur = run.settled?.[key];
  const set = (answer: Answer, why: string) => update((r) => ({ ...r, settled: { ...r.settled, [key]: { answer, why, agent, at: new Date().toISOString() } } }));
  const choices: Answer[] = ["yes", "no"];
  return (
    <span className="cr-settle">
      <span className="cr-settle__label">Final call:</span>
      {choices.map((a) => (
        <button key={a} className="cr-choice cr-choice--sm" aria-pressed={cur?.answer === a} data-answer={a} onClick={() => set(a, cur?.why ?? "")}>{a}</button>
      ))}
      {cur && (
        <input className="ui-input cr-settle__why" placeholder="why? (kept in the export)" value={cur.why} onChange={(e) => set(cur.answer, e.target.value)} />
      )}
      {cur && !cur.why.trim() && <span className="cr-settle__need">add a reason</span>}
    </span>
  );
}
