"use client";
import { vagueWords } from "@/lib/vague";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  agentAnswer, agreementByCriterion, budget, drawSample, funnel, hashCriteria, newRun, reasonFor, screensOn, timeSaved, pickStopwatch, toCSV, toMarkdown, verdict,
  type Run,
} from "@/lib/run";
import type { Answer, Candidate } from "@/lib/types";
import { Paused, advance, rescreenCriterion, suggestCriteria } from "./orchestrate";
import { excerptFor } from "@/lib/excerpt";

const STORE = "crible-run";

function download(name: string, text: string, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
}

const pct = (x: number) => (isNaN(x) ? "–" : `${Math.round(x * 100)}%`);

export type Intro = { product: string; pages: number; candidates: number; read: number; note: string };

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
    let cancelled = false;
    // the run lives in localStorage, which only exists after mount, so it is loaded here once
    (async () => {
      const example: Run | null = await fetch("/runs/example.json").then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (cancelled) return;
      setSaved(example);
      if (q.get("new") === "1") setRun(newRun());
      else if (raw && q.get("saved") !== "1") setRun(JSON.parse(raw));
      else if (example) setRun(structuredClone(example));
      else setRun(newRun());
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
      <main className="mx-auto max-w-5xl space-y-6 p-6">
        {intro ? <SavedIntro intro={intro} /> : <p>Loading…</p>}
        <p className="text-sm text-neutral-600">Loading the saved run…</p>
      </main>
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
    <main className="mx-auto max-w-5xl p-6 space-y-6">
      <header className="flex items-baseline justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl font-semibold">Crible</h1>
          <p className="text-neutral-600">Find every competitor. You decide which ones count.</p>
        </div>
        <nav className="flex gap-3 text-sm">
          <button className="underline" onClick={() => { localStorage.removeItem(STORE); setRun(newRun()); }}>Start a new run</button>
          {saved && <button className="underline" onClick={() => setRun(structuredClone(saved))}>Open the saved example</button>}
        </nav>
      </header>
      {run.savedNote && (() => {
        const f = funnel(run);
        return <SavedIntro intro={{ product: run.product, pages: f.pages, candidates: f.candidates, read: f.read, note: run.savedNote }}
          onNew={() => { localStorage.removeItem(STORE); setRun(newRun()); }} />;
      })()}
      <Steps stage={run.stage} />
      {error && <p className="rounded border border-red-300 bg-red-50 p-3 text-sm">{error}</p>}
      {status && <p className="text-sm text-neutral-600" aria-live="polite">{status}</p>}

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
  );
}

function Steps({ stage }: { stage: Run["stage"] }) {
  const steps: [Run["stage"], string][] = [["setup", "1. Your criteria"], ["running", "2. Find and read"], ["blind", "3. You screen blind"], ["reveal", "4. Where you split"], ["results", "5. Your landscape"]];
  return (
    <ol className="flex flex-wrap gap-2 text-sm">
      {steps.map(([s, label]) => <li key={s} className={`rounded px-2 py-1 ${s === stage ? "bg-black text-white" : "bg-neutral-100"}`}>{label}</li>)}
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
    <section className="space-y-4">
      <label className="block">
        <span className="font-medium">What does your product do, and for whom?</span>
        <textarea className="mt-1 w-full rounded border p-2" rows={2} value={run.product}
          placeholder="An AI note-taker for B2B sales calls that fills in the CRM after each call"
          onChange={(e) => update((r) => ({ ...r, product: e.target.value }))} />
      </label>
      <label className="block">
        <span className="font-medium">Competitors you already know (comma separated)</span>
        <input className="mt-1 w-full rounded border p-2" value={known} placeholder="Gong, Otter"
          onChange={(e) => setKnown(e.target.value)}
          onBlur={() => update((r) => ({ ...r, known: known.split(",").map((s) => s.trim()).filter(Boolean) }))} />
      </label>
      <div className="space-y-2">
        <p className="font-medium">What counts as a competitor? Write it before you see any result.</p>
        <p className="text-sm text-neutral-600">Each product will be checked against every line, with a quote from its own site. These lines are locked when you start, and any later change is logged.</p>
        {crit.map((c, i) => (
          <div key={c.id}>
            <div className="flex gap-2">
              <span className="w-8 pt-2 text-sm text-neutral-500">{c.id}</span>
              <input className="flex-1 rounded border p-2" value={c.text} onChange={(e) => setCrit(i, e.target.value)} />
              <button className="text-sm underline" onClick={() => update((r) => ({ ...r, criteria: r.criteria.filter((x) => x.id !== c.id) }))}>remove</button>
            </div>
            {vagueWords(c.text).map((v) => (
              <p key={v.word} className="ml-10 text-xs text-amber-800">&ldquo;{v.word}&rdquo;: {v.hint}. You and the agent may read it differently.</p>
            ))}
          </div>
        ))}
        <div className="flex gap-3 text-sm">
          <button className="underline" disabled={crit.length >= 5}
            onClick={() => update((r) => ({ ...r, criteria: [...r.criteria, { id: `c${(r.criteria.length ? Math.max(...r.criteria.map((x) => Number(x.id.slice(1)))) : 0) + 1}`, text: "" }] }))}>
            Add a criterion</button>
          <button className="underline" disabled={busy || run.product.trim().length < 10}
            onClick={() => go(async () => {
              setStatus("Suggesting a starter set");
              const { result } = await suggestCriteria(run.product, groqKey || undefined);
              update((r) => ({ ...r, criteria: result.criteria.map((t, i) => ({ id: `c${i + 1}`, text: t })) }));
            })}>Suggest a starter set (you edit it)</button>
        </div>
      </div>
      <button className="rounded bg-black px-4 py-2 text-white disabled:opacity-40" disabled={!ready || busy}
        onClick={async () => {
          const at = new Date().toISOString();
          const criteria = run.criteria.filter((c) => c.text.trim()).map((c) => ({ ...c, text: c.text.trim() }));
          const h = await hashCriteria(criteria, at);
          update((r) => ({ ...r, known: known.split(",").map((s) => s.trim()).filter(Boolean), criteria, lockedAt: at, criteriaHash: h, stage: "running" }));
        }}>Lock my criteria and start</button>
    </section>
  );
}

function Running({ run, busy, onGo, groqKey, setGroqKey }: { run: Run; busy: boolean; onGo: () => void; groqKey: string; setGroqKey: (s: string) => void }) {
  const read = run.candidates.filter((c) => c.page).length;
  const a = run.candidates.filter((c) => c.screenA).length, b = run.candidates.filter((c) => c.screenB).length;
  const ok = run.candidates.filter((c) => c.page?.ok).length;
  useEffect(() => { if (!busy && run.queries.length === 0) onGo(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="space-y-3">
      <p className="text-sm">Criteria locked {run.lockedAt?.replace("T", " ").slice(0, 16)} UTC · fingerprint <code>{run.criteriaHash?.slice(0, 12)}</code></p>
      <ul className="grid grid-cols-2 gap-2 text-sm md:grid-cols-5">
        <Stat label="Search queries" value={run.queries.length} />
        <Stat label="Pages found" value={run.hits.length} />
        <Stat label="Candidate products" value={run.candidates.length} />
        <Stat label="Sites read" value={`${read} / ${run.candidates.length}`} />
        <Stat label="Screened (A / B)" value={`${a} / ${b} of ${ok}`} />
      </ul>
      <p className="text-sm text-neutral-600">Free models share small per-minute limits, so a run takes a few minutes. If it pauses, press Resume: nothing found so far is lost.</p>
      <div className="flex flex-wrap items-center gap-3">
        <button className="rounded bg-black px-4 py-2 text-white disabled:opacity-40" disabled={busy} onClick={onGo}>{busy ? "Working…" : "Resume"}</button>
        <label className="text-sm">Your own free Groq key (optional, used for this run only, never stored):
          <input className="ml-2 rounded border p-1" type="password" value={groqKey} onChange={(e) => setGroqKey(e.target.value)} placeholder="gsk_…" />
        </label>
      </div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return <li className="rounded border p-2"><div className="text-xl font-semibold">{value}</div><div className="text-neutral-600">{label}</div></li>;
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
    <div className="max-h-96 overflow-auto rounded bg-neutral-50 p-2 text-sm">
      <p className="mb-1 text-xs text-neutral-600">
        {c.page?.kind === "snippets" ? "The site couldn't be read; these are search snippets about it." : "The excerpt of the site both models read."}
      </p>
      {!!c.page?.injected?.length && (
        <p className="mb-1 text-xs text-red-700" title={c.page.injected.join("\n")}>
          This page had {c.page.injected.length} line{c.page.injected.length > 1 ? "s" : ""} addressed to AI models. They were removed before either model read it.
        </p>
      )}
      {text.split("\n").map((line, k) => (
        <span key={k} className={`block ${relevant(line, criteria) ? "bg-amber-100" : ""}`}>{line || "\u00a0"}</span>
      ))}
      <p className="mt-1 text-xs text-neutral-600">Shaded lines mention words from your criteria.</p>
    </div>
  );
}

function Blind({ run, update }: { run: Run; update: (fn: (r: Run) => Run) => void }) {
  const sample = run.blind.sample.map((id) => run.candidates.find((c) => c.id === id)).filter(Boolean) as Candidate[];
  const done = sample.filter((c) => run.criteria.every((cr) => run.blind.labels[c.id]?.[cr.id])).length;
  const [i, setI] = useState(0);
  // the founder's clock starts when the blind sample is first on screen
  useEffect(() => { if (!run.blind.startedAt) update((r) => ({ ...r, blind: { ...r.blind, startedAt: new Date().toISOString() } })); }, [run.blind.startedAt, update]);
  const c = sample[Math.min(i, sample.length - 1)];
  if (!c) return <p>No screened candidates to check.</p>;
  const set = (cid: string, a: Answer) => update((r) => ({ ...r, blind: { ...r.blind, labels: { ...r.blind.labels, [c.id]: { ...r.blind.labels[c.id], [cid]: a } } } }));
  return (
    <section id="blind" className="space-y-3">
      <p>Before you see what the agent decided, judge {sample.length} of the products yourself, from the same evidence it read. This shows you how far to trust its other answers, and where your own criteria are fuzzy.</p>
      <p className="text-sm text-neutral-600">{done} of {sample.length} done · product {i + 1}</p>
      <div className="space-y-2 rounded border p-3">
        <h2 className="text-lg font-semibold">{c.name} <a className="text-sm font-normal underline" href={c.url} target="_blank" rel="noreferrer">{c.domain || c.url}</a></h2>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-2">
            <p className="text-xs text-neutral-600">Your criteria. Does this product meet each one, going only by the text on the right?</p>
            {run.criteria.map((cr) => (
              <div key={cr.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="w-full">{cr.id}: {cr.text}</span>
                {(["yes", "no", "unclear"] as Answer[]).map((a) => (
                  <button key={a} onClick={() => set(cr.id, a)}
                    className={`rounded border px-3 py-1 ${run.blind.labels[c.id]?.[cr.id] === a ? "bg-black text-white" : ""}`}>
                    {a === "unclear" ? "can't tell" : a}</button>
                ))}
              </div>
            ))}
          </div>
          <Evidence c={c} criteria={run.criteria.map((x) => x.text)} />
        </div>
      </div>
      <div className="flex gap-3">
        <button className="rounded border px-3 py-1" disabled={i === 0} onClick={() => setI(i - 1)}>Previous</button>
        <button className="rounded border px-3 py-1" disabled={i >= sample.length - 1} onClick={() => setI(i + 1)}>Next</button>
        <button className="rounded bg-black px-4 py-1 text-white disabled:opacity-40" disabled={done < Math.min(10, sample.length)}
          onClick={() => update((r) => ({ ...r, stage: "reveal", blind: { ...r.blind, revealedAt: new Date().toISOString() } }))}>
          Show me where we split {done < Math.min(10, sample.length) ? `(${Math.min(10, sample.length) - done} more)` : ""}</button>
      </div>
    </section>
  );
}

function Reveal({ run, update, busy, onRescreen }: { run: Run; update: (fn: (r: Run) => Run) => void; busy: boolean; onRescreen: (cid: string) => void }) {
  const rows = useMemo(() => agreementByCriterion(run), [run]);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  return (
    <section className="space-y-4">
      <p>Here is where you and the agent read the same evidence differently. A criterion with many splits is usually one the agent can&apos;t apply the way you mean it. Rewrite it, and only that criterion is checked again.</p>
      {rows.map((r) => (
        <div key={r.criterion.id} className="space-y-2 rounded border p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-semibold">{r.criterion.id}: {r.criterion.text}</h3>
            <span className="text-sm">agreed on {pct(r.raw)} of {r.n} (95% interval {pct(r.ci[0])}–{pct(r.ci[1])}) · AC1 {isNaN(r.ac1) ? "–" : r.ac1.toFixed(2)} · {r.splits.length} splits</span>
          </div>
          {r.n > 0 && r.n < 10 && <p className="text-xs text-neutral-600">Few comparable answers, so this number is rough.</p>}
          {(() => {
            const opposite = r.splits.filter((s) => s.founder !== "unclear" && s.agent !== "unclear");
            const gaps = r.splits.filter((s) => !(s.founder !== "unclear" && s.agent !== "unclear"));
            const row = (s: (typeof r.splits)[number]) => {
              const v = screensOn(s.candidate, r.criterion.id);
              return (
                <li key={s.candidate.id} className="rounded bg-neutral-50 p-2">
                  <b>{s.candidate.name}</b>: you said <b>{s.founder === "unclear" ? "can't tell" : s.founder}</b>, the agent said <b>{s.agent}</b>
                  {v.why === "models split" && <span className="text-neutral-600"> (its two models disagreed)</span>}
                  {v.why === "page silent" && s.agent === "unclear" && <span className="text-neutral-600"> (the page says nothing either way)</span>}
                  {[["Model A", v.a], ["Model B", v.b]].map(([label, x]) => {
                    const sv = x as typeof v.a;
                    return sv.quote ? <span key={label as string} className="block text-xs text-neutral-600">{label as string} ({sv.answer}): “{sv.quote}”</span> : null;
                  })}
                  <Settle run={run} update={update} candidateId={s.candidate.id} criterionId={r.criterion.id} agent={s.agent} />
                </li>
              );
            };
            return (
              <>
                {opposite.length > 0 && <p className="text-sm font-medium">You and the agent gave opposite answers ({opposite.length})</p>}
                <ul className="space-y-1 text-sm">{opposite.map(row)}</ul>
                {gaps.length > 0 && <p className="text-sm font-medium">One of you couldn&apos;t tell ({gaps.length})</p>}
                <ul className="space-y-1 text-sm">{gaps.map(row)}</ul>
              </>
            );
          })()}
          {editing === r.criterion.id ? (
            <div className="flex gap-2">
              <input className="flex-1 rounded border p-2" value={draft} onChange={(e) => setDraft(e.target.value)} />
              <button className="rounded bg-black px-3 text-white disabled:opacity-40" disabled={busy || draft.trim().length < 5}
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
            <button className="text-sm underline" onClick={() => { setEditing(r.criterion.id); setDraft(r.criterion.text); }}>Rewrite this criterion</button>
          )}
        </div>
      ))}
      {run.revisions.length > 0 && (
        <details className="text-sm"><summary>Criteria changes ({run.revisions.length}), logged after the lock</summary>
          <ul>{run.revisions.map((v, i) => <li key={i}>{v.at.slice(0, 16)} {v.criterionId}: “{v.from}” → “{v.to}” ({v.reason})</li>)}</ul>
        </details>
      )}
      <button className="rounded bg-black px-4 py-2 text-white disabled:opacity-40" disabled={busy} onClick={() => update((r) => ({ ...r, stage: "results" }))}>See my landscape</button>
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
    <section className="space-y-4">
      <ol className="flex flex-wrap items-center gap-2 text-sm">
        <li className="rounded border px-2 py-1">{f.pages} pages found</li>→
        <li className="rounded border px-2 py-1">{f.candidates} products named</li>→
        <li className="rounded border px-2 py-1">{f.read} sites read</li>→
        <li className="rounded border bg-green-50 px-2 py-1">{f.include} meet all your criteria</li>
        <li className="rounded border bg-amber-50 px-2 py-1">{f.split} need your call</li>
        <li className="rounded border px-2 py-1">{f.exclude} excluded, each with a reason</li>
      </ol>
      <div className="grid gap-3 md:grid-cols-2 text-sm">
        <div className="rounded border p-3"><b>You already knew:</b>{" "}
          {knownFound.length === 0 ? "none listed" : knownFound.map(({ k, hit }) => {
            if (!hit) return `${k} (no site found)`;
            const v = verdict(run, hit);
            const why = v === "exclude" ? reasonFor(run, hit) : null;
            return `${k} (${v === "include" ? "meets every criterion" : v === "exclude" ? `fails ${why?.criterionId ?? "a criterion"}` : v === "not read" ? "site not readable" : "needs your call"})`;
          }).join(", ")}
        </div>
        <div className="rounded border p-3"><b>New to you, meeting every criterion:</b> {newIncluded.map((c) => c.name).join(", ") || "none"}</div>
      </div>
      <TimeLine run={run} />
      <p className="text-sm">Mark the 1-3 closest rivals and any substitutes. That choice is yours; the table only shows the evidence.</p>
      <table className="w-full text-sm">
        <thead><tr className="text-left"><th>Product</th><th>Verdict</th>{run.criteria.map((c) => <th key={c.id} title={c.text}>{c.id}</th>)}<th>Your pick</th></tr></thead>
        <tbody>
          {sorted.map((c) => (
            <tr key={c.id} className="border-t align-top">
              <td className="py-1"><a className="underline" href={c.url} target="_blank" rel="noreferrer">{c.name}</a>{c.page?.kind === "snippets" && <span className="block text-xs text-neutral-500">from search snippets</span>}</td>
              <td>
                {verdict(run, c)}
                {(() => {
                  const why = verdict(run, c) === "exclude" ? reasonFor(run, c) : null;
                  if (!why) return null;
                  return <span className="block max-w-xs text-xs text-neutral-600">{why.byFounder ? `you said no to ${why.criterionId}` : `${why.criterionId}: “${why.quote}”`}</span>;
                })()}
              </td>
              {run.criteria.map((cr) => {
                const a = run.blind.labels[c.id]?.[cr.id] ?? agentAnswer(c, cr.id);
                const q = c.screenA?.judgements.find((j) => j.criterionId === cr.id && j.quoteOk)?.quote || c.screenB?.judgements.find((j) => j.criterionId === cr.id && j.quoteOk)?.quote;
                return <td key={cr.id} title={q ? `“${q}”` : "no quote"}>{a}{run.blind.labels[c.id]?.[cr.id] ? " (you)" : ""}</td>;
              })}
              <td>
                <select className="rounded border" value={run.picks[c.id] ?? ""} onChange={(e) => update((r) => ({ ...r, picks: { ...r.picks, [c.id]: e.target.value as Run["picks"][string] } }))}>
                  <option value="">–</option><option value="closest">closest rival</option><option value="substitute">substitute</option>
                </select>
                {run.picks[c.id] && (
                  <input className="mt-1 block w-40 rounded border p-1 text-xs" placeholder="why?" value={run.pickWhy?.[c.id] ?? ""}
                    onChange={(e) => update((r) => ({ ...r, pickWhy: { ...r.pickWhy, [c.id]: e.target.value } }))} />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <label className="block text-sm">What do customers do today instead (the status quo)?
        <input className="mt-1 w-full rounded border p-2" value={run.statusQuo} onChange={(e) => update((r) => ({ ...r, statusQuo: e.target.value }))} placeholder="For example: a spreadsheet, an agency, or doing nothing" />
      </label>
      <div className="flex gap-3">
        <button className="rounded border px-3 py-1" onClick={() => download("crible-landscape.md", toMarkdown(run), "text/markdown")}>Download Markdown</button>
        <button className="rounded border px-3 py-1" onClick={() => download("crible-landscape.csv", toCSV(run), "text/csv")}>Download CSV</button>
        <button className="rounded border px-3 py-1" onClick={() => download("crible-run.json", JSON.stringify(run, null, 1), "application/json")}>Download the full run</button>
      </div>
    </section>
  );
}

function Budget({ run }: { run: Run }) {
  const b = budget(run);
  if (!b.calls && !b.refused) return null;
  return (
    <footer className="border-t pt-3 text-xs text-neutral-600">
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
    <p className="rounded border p-3 text-sm">
      <b>Time:</b> you spent {m(t.founderMinutes)} on the blind check; the agent worked for {m(t.agentMinutes)} on its own.
      Reading and judging all {t.read} products by hand at {per} each would take about {m(t.manualMinutes)}.
      {t.manualSource === "yours" ? (
        <span className="block text-xs text-neutral-600">Measured on you: {per} per product is your own average over the {t.timedProducts} product{t.timedProducts > 1 ? "s" : ""} you screened the old way in this run.</span>
      ) : (
        <span className="block text-xs text-neutral-600">Estimate, not a measured saving: {per} per record is the measured screening time from a published systematic-review study (SWAR-1, Devane et al., Cochrane Colloquium 2014), not a timing of founders. Time two products the old way, before the blind check, to replace it with your own figure.</span>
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
    <section id="stopwatch" className="space-y-2 rounded border p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p><b>Optional, about 3 minutes:</b> screen {ids.length} products the old way, so the time saved is measured on you instead of estimated. {done ? `${done} of ${ids.length} timed.` : ""}</p>
        <button className="rounded border px-3 py-1" onClick={() => setOpen(!open)}>{open ? "Hide" : "Time the old way"}</button>
      </div>
      {open && ids.map((id) => {
        const c = run.candidates.find((x) => x.id === id);
        const row = rows.find((s) => s.id === id);
        if (!c) return null;
        return (
          <div key={id} className="space-y-1 border-t pt-2">
            <p>
              <b>{c.name}</b>{" "}
              {!row ? (
                <button className="rounded bg-black px-3 py-1 text-white" onClick={() => { start(id); window.open(c.url, "_blank", "noopener"); }}>
                  Start the clock and open their site</button>
              ) : row.finishedAt ? (
                <span className="text-neutral-600">done in {Math.max(1, Math.round((Date.parse(row.finishedAt) - Date.parse(row.startedAt)) / 1000))} s</span>
              ) : (
                <a className="underline" href={c.url} target="_blank" rel="noreferrer">their site (clock running)</a>
              )}
            </p>
            {row && !row.finishedAt && run.criteria.map((cr) => (
              <div key={cr.id} data-criterion={cr.id} className="flex flex-wrap items-center gap-2">
                <span className="w-full md:w-1/2">{cr.id}: {cr.text}</span>
                {(["yes", "no", "unclear"] as Answer[]).map((a) => (
                  <button key={a} onClick={() => set(id, cr.id, a)}
                    className={`rounded border px-3 py-1 ${row.labels?.[cr.id] === a ? "bg-black text-white" : ""}`}>{a === "unclear" ? "can't tell" : a}</button>
                ))}
              </div>
            ))}
          </div>
        );
      })}
      <p className="text-xs text-neutral-600">These two aren&apos;t in your blind sample, and your answers here don&apos;t count toward agreement. The clock stops when you&apos;ve answered every criterion.</p>
    </section>
  );
}

function SavedIntro({ intro, onNew }: { intro: Intro; onNew?: () => void }) {
  return (
    <section className="space-y-3 rounded border p-4">
      <h2 className="text-xl font-semibold">Who else does what you do?</h2>
      <p>Crible reads every competing product&apos;s own site, checks it against your definition of a competitor, and shows you where you and the agent disagree.</p>
      <p className="text-sm">Two AI models from different families check every product separately, each quoting the site. Where they disagree, Crible says so instead of picking one, and you make the call. (A <i>crible</i> is a sieve in French.)</p>
      <p className="text-sm text-neutral-600">This is a saved run for: <i>{intro.product}</i></p>
      <ol className="flex flex-wrap items-center gap-2 text-sm">
        <li className="rounded border px-2 py-1">{intro.pages} pages found</li>→
        <li className="rounded border px-2 py-1">{intro.candidates} products named</li>→
        <li className="rounded border px-2 py-1">{intro.read} sites read and screened twice</li>
      </ol>
      <p className="text-xs text-neutral-600">{intro.note}</p>
      <div className="flex flex-wrap gap-3">
        <a href="#blind" className="rounded bg-black px-4 py-2 text-white">Try the blind check on this run</a>
        <button className="rounded border px-4 py-2" disabled={!onNew} onClick={onNew}>Start your own run</button>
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
    <span className="mt-1 flex flex-wrap items-center gap-2 text-xs">
      <span>Final call:</span>
      {choices.map((a) => (
        <button key={a} className={`rounded border px-2 ${cur?.answer === a ? "bg-black text-white" : ""}`} onClick={() => set(a, cur?.why ?? "")}>{a}</button>
      ))}
      {cur && (
        <input className="w-64 rounded border p-1" placeholder="why? (kept in the export)" value={cur.why} onChange={(e) => set(cur.answer, e.target.value)} />
      )}
      {cur && !cur.why.trim() && <span className="text-amber-800">add a reason</span>}
    </span>
  );
}
