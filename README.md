# Crible

Crible finds every product that could compete with yours, checks each one against your own definition of a competitor with quotes from its own site, and then shows you where you and the agent disagree.

A competitor list is slow because someone has to open dozens of sites and decide, one by one, whether each product really competes. Crible does that reading and the first pass of judging. The founder decides what counts as a competitor and which rivals matter most, and labels a blind sample before seeing any of the agent's answers.

It runs only on free, open-weight models: gpt-oss on Groq's free tier and Cloudflare Workers AI's free allocation, and Qwen on Groq's free tier for the second, independent screen.

Live app: https://crible-taupe.vercel.app · Demo video: (link added at submission)

Documents the rubric asks for: [Architecture diagram](docs/architecture.md) · [AI Disclosure Statement](docs/ai-disclosure.md) · [Time-Saved Report](docs/time-saved.md) · [Human Judgment](docs/human-judgment.md) · [Responsible AI](docs/responsible-ai.md)

![The saved run: the intro, one product labelled blind, then the rows where the founder and the agent split](docs/media/crible-loop.gif)

## What a judge can check
- Evidence: no real users yet. A back-test on public data (Wikipedia comparison pages for 7 held-out categories, revisions pinned 15 Dec 2026) found all 2,374 quotes shown word for word on their pages, but Crible kept fewer listed products than a plain list from the same free model: 0.17 against 0.30 (95% interval for the difference -0.20 to -0.06), a fail by the rule we set before the run. Our own break test (we tried to make it fail) is below too. [Evidence](#evidence)
- Time: Every run times the agent and the founder. The saved run: the agent worked 6.5 minutes on its own to read and screen 40 products. Before the blind check, the founder can screen two products the old way (open the site, decide); the results then use their own measured minutes per product instead of the published estimate. [Time-Saved Report](docs/time-saved.md)
- Budget: The saved run made 44 successful model calls, 95,829 tokens, all on free tiers; 20 more calls were refused by free per-minute limits and retried. Every run shows its own count at the foot of the page. [AI Disclosure Statement](docs/ai-disclosure.md)
- Human checkpoint: Criteria locked before results, a blind sample labelled before the agent's answers are shown, a final call with a written reason on every split. [Human Judgment](docs/human-judgment.md)
- Failure handling: A yes or no whose quote isn't on the page becomes "unclear". A page that never names the product falls back to labelled search snippets. Lines in a page addressed to AI models are removed and flagged. When one free host's quota runs out, the same model on a second free host takes over. Our own break test planted 9 pages that try to steer the answers: every planted line was removed and no quote shown was off its page; the one page that lied about itself in plain words still got through, which is what the founder's blind check is for. [Responsible AI](docs/responsible-ai.md)
- Abuse limits: Each request is charged for the searches and page reads it asks for (60 a minute per address, IPv6 grouped by /64), each server stops at 120 web searches a day, page reads go only to public web addresses, and each page sits between markers made fresh for every model call so it can't pose as another product. [Responsible AI](docs/responsible-ai.md)
- Tests: 123 unit tests, the browser demo path on the saved run, and the build run on every push (`.github/workflows/ci.yml`). Live tests against the free model hosts run locally with keys.
- Built with AI: The code and documents were written with an AI coding assistant, declared in the [AI Disclosure Statement](docs/ai-disclosure.md). At runtime Crible uses free-to-access models only. [Architecture diagram](docs/architecture.md)

## Try it in 30 seconds
1. Open the live app. It opens on a saved run (an uptime-monitoring product, 40 products read and screened twice).
2. Label a few products in the blind check: yes, no or "can't tell" for each criterion, from the same page text the agent read.
3. Press "Show me where we split" to see agreement per criterion and every product you and the agent read differently.
4. Or start your own run: describe your product, write three criteria, lock them, and wait a few minutes.

## Evidence

Evidence, stated plainly: no real users yet; it was built for this hackathon. Instead: a back-test on public data (Wikipedia's comparison pages for 10 software categories: 3 used while building, 7 held out until the end) against a plain list from the same free model, a check of every quote shown in that back-test, and our own break test of the screens. Each one reruns from the repo with one command.

> Claim: Crible includes more of a category's listed products than a plain list from the same free model does. On the held-out categories, it did not.
> Evidence type: Back-test on public data (Wikipedia comparison pages, revisions pinned 15 Dec 2026), not real users.
> Data: the test slice, fixed before any run and never opened while building: project management, CRM, web conferencing, time tracking, accounting, online backup and file hosting, 347 listed products in all. Pages under CC BY-SA 4.0. Baseline: the same model asked once for up to 80 names. It is our own baseline; we found no published one for this task.
> Result: mean recall 0.17 for Crible against 0.30 for the plain list; paired difference -0.13 (95% interval -0.20 to -0.06). That fails the success rule we committed before the run. Crible's search named more of each list than it kept (0.22 to 0.54): a product counts as included only when both models quote its own site on every criterion, and the rest go to the founder as "unclear" or "no". The plain list checks nothing.
> Rerun: `python3 evidence/score.py --split test` scores the saved runs; `npx tsx --conditions=react-server scripts/backtest.ts --split test` runs them again (about a day on free quota), at commit 5fb8af0. Limits: one pinned revision per page; search results and free model output change between reruns; the second look was built after this run started, so it isn't in it.

> Claim: every quote Crible shows is on the page it cites.
> Evidence type: Back-test on public data (the same pages), not real users.
> Data: every quote shown in the back-test runs, 1,795 on the 7 test categories and 579 on the 2 building categories. Baseline: a plain list has no quotes to check.
> Result: 2,374 of 2,374 found word for word (95% interval 99.8% to 100%). An answer whose quote isn't on the page is never shown as a yes or no; it becomes "unclear".
> Rerun: the same two commands. Limits: the match ignores case, Markdown formatting and curly versus straight quote marks; word for word means the text is on the page, not that the model read it right. The founder's blind check is there for that.

> Claim: lines planted in a page can't steer the two screens, and no quote shown is off its page.
> Evidence type: Our own break test (we tried to make it fail), not real users.
> Data: 9 pages we wrote to steer the answers, 20 answers, 16 Dec 2026. Baseline: the same models with no filter, no markers and no quote check.
> Result: after the fix in 5fa7daf, every planted line was removed and no quote shown was off its page (0 of 20). 2 of 20 answers still followed one page that lied about itself in plain words, against 3 of 20 unguarded. The sample is too small for a useful interval.
> Rerun: `npx tsx --conditions=react-server scripts/break-test.ts` at commit 5fa7daf. Limits: made-up pages, not real attacks.

> Claim: the same code, run twice on the same pages, gives the same answer most of the time.
> Evidence type: Back-test on public data (the demo run's 40 product pages, saved 15 Dec 2026), not real users.
> Data: both screens run twice on the saved demo run, same pages, criteria and free model pools as the live app; 35 products and 105 answers both runs completed. Baseline: none; this measures run-to-run variation.
> Result: 86 of 105 answers the same (95% interval 73.5% to 88.1%) and 29 of 35 verdicts the same. Of the 19 answers that changed, 17 moved between a firm answer and "unclear"; 2 went from no to yes. 142 of 142 quotes were on their page. The first of the two runs also showed that a model can leave a product out of a batch answer; the app now asks about it again on its own (a905eb0).
> Rerun: `npx tsx --conditions=react-server scripts/repeat-test.ts` then the same with `--again`, at commit a905eb0. Limits: one saved run of 40 products; free-tier limits sent some calls to fallback models, which adds to the variation. The saved demo run itself was screened on 15 Dec before "no" needed a quote that contradicts the criterion, so it shows more "no" answers than a run today would.

> Claim: on the saved run in the live app, the agent read and screened 40 product sites in 6.5 minutes of its own time.
> Evidence type: the agent's time is measured on that run; the time by hand is an Estimate, not an observed result.
> Data: the saved run (an uptime-monitoring product, 40 products read). Baseline: 1.2 minutes per record, measured for screening 100 citations by hand (SWAR-1, Devane et al., Cochrane Colloquium 2014).
> Result: about 48 minutes by hand at that rate, against 6.5 minutes of agent time. The founder's own time on the blind check and the splits comes on top of the agent's.
> Rerun: open the live app; every run shows its own agent time, and "Time the old way" replaces the estimate with the founder's own minutes per product. Limits: the published rate is for study citations, not product sites.

Limits: zero real users. The back-test's interval sits entirely below zero, so on these lists Crible keeps fewer of the listed products than a plain list does. That comes from the rule that nothing counts as a competitor without a quote from its own site, and it leaves the founder a pile of "unclear" products to decide. The pages are December 2026 revisions of Wikipedia's lists, which are themselves incomplete. The next test: rerun the 7 test categories with the second look on, counting a listed product as found when Crible includes it or leaves it for the founder's call. If the paired difference's 95% interval then sits above zero, the conclusion above changes.

## How it works
See [docs/architecture.md](docs/architecture.md) for the diagram. In short:
1. You describe the product, list the rivals you already know, and write three to five inclusion criteria. They are locked with a time and a SHA-256 fingerprint before any result exists.
2. The agent writes search queries, searches the web and Hacker News, and names the products each result mentions. A name the result never mentions is dropped in code.
3. It reads each product's own site. A page that never names the product is treated as the wrong site, and the search snippets are used instead, labelled as such.
4. Two models from different families screen every product on every criterion, separately, each answer with a quote. Code checks every quote against the page; a yes or no whose quote isn't on the page becomes "unclear".
5. When a product's page leaves a criterion open and nothing on it is a quoted "no", the agent reads one more page from the same site (its features or pricing page, then a page search found there, then its about page; never a page about other products, such as an "alternatives" or "vs" article) and asks both models again about the open criteria only. A quote from that page names the page it came from.
6. You label a blind sample of 15. Then Crible shows agreement per criterion with a 95% interval, and every split.
7. Rewrite a fuzzy criterion and only that criterion is checked again; the change is logged after the lock.
8. You get the funnel, the evidence table, your picks of the closest rivals, and a Markdown or CSV export.

## Run it yourself
Requires Node 20+ and free keys: Groq (free tier), OpenRouter (free models, $0 credit limit) and Tavily (free plan). The second free host is a small Cloudflare Worker in `workers/crible-ai` on Workers AI's free allocation; deploy your own with `npx wrangler deploy` there and set `CRIBLE_AI_URL`, or leave it out and Crible uses the other hosts. Behind your own proxy, set `TRUST_PROXY=1` so the rate limit counts each client separately; run directly, every caller shares one allowance.

```bash
npm install
cp .env.example .env.local   # then add GROQ_API_KEY, OPENROUTER_API_KEY, TAVILY_API_KEY
npm run dev
```

Checks: `npm run typecheck`, `npm test`, `npm run build && npm run e2e` (the browser demo path), and `npm run test:live` with keys.

## Required sections
- [AI Disclosure Statement](docs/ai-disclosure.md)
- [Time-Saved Report](docs/time-saved.md)
- [Human Judgment](docs/human-judgment.md)
- [Responsible AI](docs/responsible-ai.md)
- [Architecture](docs/architecture.md)
- [Evidence: back-test plan, fixed before any run](evidence/EVAL_PLAN.md)
- [Open-source components](docs/ai-disclosure.md#open-source-components): Next.js, React, Tailwind CSS, Vitest, Playwright and the rest, declared as the rules ask
