#!/usr/bin/env bash
# The checks that prove this project works: tests, typecheck, and the end-to-end script
# that walks the demo path in a real browser against the real API, recording a screen
# video of it. Exits non-zero when anything fails.
#
# Keep it fast enough to run often (a few minutes at most), stop any server it starts
# before it exits, and never make a check pass by skipping, weakening or special-casing it.
set -euo pipefail
cd "$(dirname "$0")"

npx tsc --noEmit -p .
npx eslint lib app tests
npx vitest run
# demo path in a real browser against a production build; its video is kept as the rough cut
./heavy.sh npx next build > .kit/logs/check-build.log 2>&1 || { tail -20 .kit/logs/check-build.log; exit 1; }
npx playwright test --reporter=line
mkdir -p .kit/rough-cut && find .kit/e2e -name "*.webm" -newer .kit/logs/check-build.log -exec cp {} .kit/rough-cut/ \;

# Evidence labels: once evidence/EVAL_PLAN.md exists, the public text (README, submission text,
# video script) must label every evidence claim for its kind.
if [ -f evidence/EVAL_PLAN.md ] && [ -f evidence_lint.py ]; then
  python3 -I evidence_lint.py
fi

echo "check.sh: all checks passed"
