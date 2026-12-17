#!/usr/bin/env python3
"""Scores the back-test runs in evidence/runs/ against the answer keys in evidence/data/.

  python3 evidence/score.py --split build      # or --split test for the one final run

Recall per category = answer-key products that Crible marks "include" (both screens say yes to every
criterion) / answer-key products. The baseline's recall counts answer-key products it lists.
Names match with the normaliser fixed in EVAL_PLAN.md (ground_truth.norm). Writes
evidence/runs/scores-<split>.csv, then prints the paired difference with its bootstrap interval."""
import json, subprocess, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from ground_truth import norm  # noqa: E402

ROOT = Path(__file__).resolve().parent


def agent_answer(c, cid):
    def ans(key):
        s = c.get(key) or {}
        return next((j["answer"] for j in s.get("judgements", []) if j["criterionId"] == cid), "unclear")
    a, b = ans("screenA"), ans("screenB")
    if a == b:
        return a
    if "no" in (a, b) and "yes" not in (a, b):
        return "no"
    return "unclear"


def same(a, b):
    """Equal after norm, or one name is the other's first or last words (at least 4 letters):
    "onenote" ~ "microsoft onenote", "roam" ~ "roam research". The same rule scores Crible and the baseline."""
    if a == b:
        return True
    short, long_ = sorted((a, b), key=len)
    if len(short) < 4:
        return False
    return long_.startswith(short + " ") or long_.endswith(" " + short)


def matched(key, names):
    return {k for k in key if any(same(k, n) for n in names)}


def included(run, criteria):
    out = []
    for c in run["crible"]["candidates"]:
        if (c.get("page") or {}).get("ok") and all(agent_answer(c, cr["id"]) == "yes" for cr in criteria):
            out.append(c["name"])
    return out


def main():
    split = sys.argv[sys.argv.index("--split") + 1] if "--split" in sys.argv else "build"
    # --suffix -second scores the second-look replays (scripts/second-look.ts) instead of the original runs
    suffix = sys.argv[sys.argv.index("--suffix") + 1] if "--suffix" in sys.argv else ""
    cats = [c for c in json.loads((ROOT / "categories.json").read_text())["categories"] if c["split"] == split]
    rows = []
    for c in cats:
        key_f, run_f = ROOT / "data" / f"{c['slug']}.json", ROOT / "runs" / f"{c['slug']}{suffix}.json"
        if not key_f.exists() or not run_f.exists():
            print(f"{c['slug']}: missing {'answer key' if not key_f.exists() else 'run'}, skipped")
            continue
        key = {norm(n) for n in json.loads(key_f.read_text())["names"]}
        run = json.loads(run_f.read_text())
        base = {norm(n) for n in run["baseline"]["names"]}
        inc = {norm(n) for n in included(run, c["criteria"])} if "crible" in run else set()
        named = {norm(x["name"]) for x in run["crible"]["candidates"]} if "crible" in run else set()
        quotes = [j for x in run.get("crible", {}).get("candidates", []) for k in ("screenA", "screenB")
                  for j in ((x.get(k) or {}).get("judgements", [])) if j.get("quote")]
        rows.append({
            "category": c["slug"], "key_n": len(key),
            "crible_recall": len(matched(key, inc)) / len(key), "baseline_recall": len(matched(key, base)) / len(key),
            "crible_found_any": len(matched(key, named)) / len(key), "crible_included": len(inc), "baseline_listed": len(base),
            "quotes_shown": len(quotes), "quotes_verbatim": sum(1 for j in quotes if j.get("quoteOk")),
            "both_hits": ";".join(sorted(matched(key, inc) & matched(key, base))),
            "only_crible": ";".join(sorted(matched(key, inc) - matched(key, base))),
            "only_baseline": ";".join(sorted(matched(key, base) - matched(key, inc))),
        })
    if not rows:
        return 1
    out = ROOT / "runs" / f"scores-{split}{suffix}.csv"
    cols = list(rows[0])
    with open(out, "w") as f:
        f.write(",".join(cols) + "\n")
        for r in rows:
            f.write(",".join(f'"{r[k]}"' if isinstance(r[k], str) else f"{r[k]:.4f}" if isinstance(r[k], float) else str(r[k]) for k in cols) + "\n")
    for r in rows:
        print(f"{r['category']:<20} n={r['key_n']:<3} crible {r['crible_recall']:.2f} (named {r['crible_found_any']:.2f})  baseline {r['baseline_recall']:.2f}  quotes verbatim {r['quotes_verbatim']}/{r['quotes_shown']}")
    print(f"scores: {out}")
    if len(rows) >= 2:
        subprocess.run([sys.executable, str(ROOT / "interval.py"), "diff", str(out), "crible_recall", "baseline_recall", "--seed", "7", "--draws", "10000"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
