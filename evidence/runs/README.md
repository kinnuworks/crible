# Run logs

One file per category: the baseline's list, every query, candidate, page and screen answer, and every model call with its host and tokens. `python3 evidence/score.py --split build` (or `--split test`) scores them.

- `note-taking.json`, `wiki.json`: building slice on the code used for the test slice (16 Dec 2026).
- `survey-v1.json`, `old-prompt/note-taking.json`: earlier building runs on older code, kept because they led to the changes logged in EVAL_PLAN.md. They are not scored.
