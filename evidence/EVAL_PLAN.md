# Evaluation plan

This plan is written and committed before any evaluation run. The commit hash and time of this file show that the question, the data, the baseline and the success rule were fixed before any result existed. If something has to change after a run, the change goes under "Changes after the first run" with its reason, and the original lines stay as they were.

There are no real users in this evaluation. Nobody was recruited, messaged or contacted for it, and our own traffic counts as testing, never as usage.

## Question
On public software categories, does Crible's sweep and screen include more of the products that an independent public list names than the obvious build does (asking the same free AI model directly for a list of competitors)?

## Metric and threshold
- Metric: per category, recall = (products on the public list that Crible marks "include") / (products on the public list), names matched after lower-casing and removing punctuation, legal suffixes and the words "software", "app", "online". Reported per category and as the mean over the test slice, and as the paired difference (Crible minus baseline) per category. Secondary: share of quotes shown to the user that appear verbatim in the page they cite (k of n, checked in code), and the recall of Crible's sweep before screening.
- Threshold: mean paired difference above 0 on the test slice (see Success rule). Secondary: 100% of quotes shown are verbatim (unverified quotes are never shown).
- Interval: 95%, from `python3 evidence/interval.py` (Wilson for k of n, bootstrap for a mean or a difference)

## Data
- Dataset: Wikipedia "Comparison of ... software" pages, English Wikipedia, CC BY-SA 4.0 (https://en.wikipedia.org/wiki/Wikipedia:Text_of_the_Creative_Commons_Attribution-ShareAlike_4.0_International_License). The list for a category = the first-column product names of the page's comparison tables (wikitable class), extracted by evidence/ground_truth.py from the pinned revision.
- Version or hash: pinned revision ids, read 15 Dec 2026: Comparison_of_note-taking_software 1386024619; Comparison_of_wiki_software 1384607692; Comparison_of_survey_software 1391035879; Comparison_of_project_management_software 1388861853; Comparison_of_CRM_systems 1390277477; Comparison_of_web_conferencing_software 1388232870; Comparison_of_time-tracking_software 1376230203; Comparison_of_accounting_software 1385187166; Comparison_of_online_backup_services 1379938352; Comparison_of_file_hosting_services 1391506203. The rerun fetches exactly these revisions (action=raw&oldid=...).
- Split: by category, fixed now. Building slice (may be opened and tuned on): note-taking, wiki, survey. Test slice (never opened or run while building, run once at the end): project management, CRM, web conferencing, time tracking, accounting, online backup, file hosting (7 categories). Leakage control: wikipedia.org and pages quoting it (wikiwand.com, wikiwand.net, dbpedia.org, everybodywiki.com) are excluded from Crible's sources for every run; Crible's description and criteria for each category come only from the page's first sentence, written once into evidence/categories.json before any run.

## Baseline
- Whose: no published baseline for this task was found (existence check, 15 Dec). Baseline is the obvious build that the AI defaults and most rivals ship: one call to the same free model, same temperature, asked "List every software product that competes in: <category description>. Up to 80 names, one per line.", scored with the same matcher. This baseline is ours, run by us; it is labelled that way wherever it appears.

## Success rule
On the 7 test categories, the mean paired recall difference (Crible minus baseline) is above 0 and the low end of its 95% bootstrap interval (evidence/interval.py, 10,000 resamples of categories, seed 7) is above 0. If not, we report that Crible did not beat the baseline, with the numbers.

## Models and seeds
- Models: an AI model on a free tier (the same one for Crible's screen and the baseline), temperature 0. Crible's second screen uses a second free model from another family. Search: a free web search API, 1 run per category.
- Seeds: 7 (bootstrap and any sampling). Free search and model outputs can still vary between reruns; the run log with every query and response is saved to evidence/runs/.

## How results are reported
Every result names its kind at first mention, gives n, the source, the period and a 95% interval, and links its rerun command and commit. Measured numbers and estimates are kept apart, and failures are shown next to successes.

| Kind | Label at first mention | Travels with the number | Never used for this kind |
|---|---|---|---|
| Replay on public data | Back-test on public data (<dataset>, <years>) | n records, source and licence, period, whose baseline, 95% interval, rerun command and commit | `users`, `patients helped`, `customers`, `pilot`, `deployed with`, `proven`, `clinically validated` |
| Estimate from a replay | Estimate, not an observed result | the assumptions, and the data fields used to price it | `impact achieved`, `saved X hours for users`, `lives saved` |
| Real public system | Test transactions from wallets we control (addresses listed), or replayed in our own forks | counts, links, addresses | `users`, `volume`, `traction` |
| Break test | Our own break test (we tried to make it fail) | what we tried, how many attempts, what broke and what we fixed | `users`, `testers`, `validated` |

The README and the submission text open their evidence section with one line before any number:

> Evidence, stated plainly: no real users yet; it was built for this hackathon. Instead: <a back-test on <dataset> against <published baseline>>, <test transactions from wallets we control>, <our own break test of <the main claim>>. Each one reruns from the repo with one command.

Then one card per claim:

> Claim: <product> <does k of n <cases>> at <budget>.
> Evidence type: <label from the table above>, not real users.
> Data: <dataset, link, licence>, <period>, <n rows>. Baseline: <source> scores <x> on the same split.
> Result: <y> (95% interval <a> to <b>).
> Rerun: `<command>` at commit <hash>. Limits: <historical data, no live behaviour; any specific skew>.

Then a short limits paragraph, in numbers: zero real users, the interval, the data's years, and the next real test, with the metric and threshold that would change the conclusion.

## Changes after the first run
- 15 Dec 2026 ~18:45 IST, after the first building-slice run (survey only: Crible 0.23 vs baseline 0.69): Crible's sweep adds two candidate sources the app already promised or that a founder would use: the products an AI model names from memory (each still read and screened like any other) and the founder's known rivals (none in the back-test, where the known list is empty). The candidate cap rose from 40 to 60. Reason: the first run showed search alone missed most list products. The metric, data, baseline, success rule and the test slice are unchanged, and the test slice is still unopened.
- 15 Dec 2026 ~18:47 IST: in the back-test only, screen A is pinned to the same model as the baseline (openai/gpt-oss-120b) and waits for free quota instead of falling back to other models, so both arms use the same model. Reason: on the first run the fallback model failed on most batches.
- 15 Dec 2026 ~19:05 IST: lines on a fetched page that address an AI model are removed before screening (an injection guard). Expected effect on recall: none, unless a listed product's page carries such lines.
- 15 Dec 2026 ~20:20 IST: the same model (openai/gpt-oss-120b, temperature 0) may now be served by either of two free hosts, Groq or Cloudflare Workers AI's free allocation, for both screen A and the baseline. Reason: Groq's free tier caps this model at 200,000 tokens a day, which would stretch the 10 categories past the deadline. The model weights are the same on both hosts; each call's host is logged in the run file.
- 15 Dec 2026 ~20:45 IST: the screening prompt now answers "no" only when the quoted text contradicts the criterion; a page that doesn't address it is "unclear". Reason: on the saved development run, both models marked products "no" on quotes such as customer counts that say nothing either way. Applies to the app and the back-test alike.
- 15 Dec 2026 ~21:10 IST, after the note-taking building run: (1) names also match when one is the other's first or last words and the shorter has at least 4 letters ("OneNote" and "Microsoft OneNote", "Roam Research" and "Roam"); the rule scores Crible and the baseline alike (evidence/score.py, same()). (2) Before the 60-candidate cap, Crible ranks founder rivals, then products both the model and the search found, then alternates model-memory leads and search-only products; before, search-hit counts alone decided and listicle results pushed out on-topic leads (lib/merge.ts rankCandidates, used by the app and the back-test). (3) Model-memory leads come from gpt-oss-120b (the baseline's model) and ask for up to 60. All three found on the building slice only; the test slice is still unopened.
- 15 Dec 2026 ~21:45 IST: screen B (qwen3.8-27b) may also be served by Workers AI's free allocation. Reason: Groq's free tier allows this model 100 requests a day, which stopped the building run. Same model weights on both hosts; each call's host is logged.
- 16 Dec 2026 ~12:30 IST, before the test slice: the back-test calls both screening models on Groq only. Workers AI's free allocation (10,000 neurons a day) ran out within minutes of each reset and is left to the live app. The third building category (survey) was not rerun on the final code, so the test slice could start: Groq's free tier allows each screening model 100 requests a day and a category needs about 22, so the 7 test categories take about a day and a half. Building-slice result on the final code (2 categories, note-taking and wiki): Crible 0.21 and 0.23 against the baseline's 0.38 and 0.30. Nothing else changed; the test slice is still unopened.
- 16 Dec 2026 ~15:30 IST, while the test slice runs: the injection filter gained patterns found by our own break test (5fa7daf), and screen B gained free fallback models the back-test does not use. The test-slice process loaded its code at start (5fb8af0), so the test slice is scored on the earlier filter. Expected effect on recall: none unless a listed product's page carries such a line; the run log keeps every removed line.
- 16 Dec 2026 ~18:30 IST, while the test slice runs: the test answer keys were fetched once the first test category (project-management) had finished, and that category was scored: Crible 0.13 (its sweep named 0.22), baseline 0.16, 264 of 264 quotes verbatim. The running process loaded its code at start and nothing it uses has changed. Four keys keep a table header cell as a name ("Systems", "Package", "Provider", "Web host", "Free"): the parser was fixed before any run, so it stays as it is; the extra name lowers Crible's and the baseline's recall alike.
- 17 Dec 2026 ~22:30 IST, after the first 6 test categories: the second look (one more page from the product's own site, both screens asked again on the open criteria only; commits 0902f1c to 28d38ee) was replayed on the saved note-taking building run (scripts/second-look.ts, same candidates, same first screens, same two models on Groq). Labelled as a building-slice replay, not held out. It read a second page for 10 of the 13 products that had open criteria and settled 9 of their 23 open criteria (8 yes, 1 no, each with a quote found on that page). Recall did not move: Crible 0.21 vs baseline 0.38, the same as without it (evidence/runs/scores-build-second.csv). One of the 9 answers came from the product's own "OneNote alternatives" article, a page that describes other products, so from 4b8d431 the second look tries features and pricing first and skips alternatives, versus, comparison and best-of pages. The wiki replay was still running on the earlier page order.
- 18 Dec 2026 ~03:30 IST: the wiki replay of the second look finished (building slice, replayed, not held out, same code and page order as the note-taking replay). 13 products had open criteria and no quoted "no"; 12 got a second page, and 5 of their 19 open criteria were settled (4 yes, 1 no, each quoted from that page). Recall did not move: Crible 0.23 vs baseline 0.30 (evidence/runs/scores-build-second.csv). One of the yes answers came from ONES's own best-of wiki list (/blog/best-wiki-collaboration-jira-equivalent), the kind of page 4b8d431 now skips.
- 18 Dec 2026 ~04:30 IST: the test slice is complete. The seventh category (file hosting) finished and all 7 were scored once (`python3 evidence/score.py --split test`, evidence/runs/scores-test.csv): Crible's mean recall 0.17 against the baseline's 0.30, paired difference -0.13 (95% bootstrap interval -0.20 to -0.06, n=7, seed 7). The success rule is not met; Crible did not beat the baseline. Quotes shown: 1,795 of 1,795 verbatim. The run used the code at 5fb8af0 throughout; the second look is not in it. Retries were free-tier rate limits (Groq 429) and brief network errors only.
