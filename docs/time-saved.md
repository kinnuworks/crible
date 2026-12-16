# Time-Saved Report

## The task
An early-stage founder needs a competitor list they can defend: on the competitor slide of a deck, in an
accelerator application, or when an investor asks "who else does this?". The list has to say what counts
as a competitor and show why each product is in or out.

## Before: by hand
Search with a handful of queries, open each product's site, read enough to decide whether it meets the
founder's idea of a competitor, and note why. The slow part is reading and judging each candidate.

We have no timing of founders doing this, and we did not recruit anyone to time. The closest measured
figure we found is from systematic reviews, where screening records against written inclusion criteria
is the same kind of work: one-stage screening of 100 citations took 120 minutes, about 1.2 minutes per
record (SWAR-1, Devane et al., Cochrane Colloquium 2014,
https://abstracts.cochrane.org/2014-hyderabad/citation-screening-systematic-reviews-two-approaches-two-authors-and-time-taken-swar).
A citation is shorter than a product homepage, so 1.2 minutes per product is likely low.

## After: with Crible
The agent writes the queries, searches, names the products, reads each one's site and screens it twice.
The founder writes the criteria (a few minutes), labels a blind sample of 15 products, reviews the splits
and picks the closest rivals.

## How the saving is measured
Every run records, in the founder's browser:
- the agent's working time, from start to the blind check;
- the founder's time on the blind check, from the moment the sample appears to the reveal;
- the number of products read;
- optionally, the founder's own time per product the old way. Before the blind check, Crible offers two products outside the blind sample. The founder clicks "Start the clock and open their site", reads the product's own site in a new tab and answers each criterion. The clock stops at the last answer.

The results screen and the export multiply the number of products read by a per-product time. When the founder timed at least one product the old way, that time is their own measured average, labelled "Measured on you". When they timed none, it is the 1.2 minutes per record from the study above, labelled as an estimate.

The founder's timing covers reading one site and deciding. It leaves out searching for the products and opening each one, so it still undercounts the time a list by hand takes.

## Runs so far
Agent time comes from each run's own log. The manual figure is the published 1.2 minutes per record, an
estimate, because no founder was timed: we did not recruit anyone.

| Run | Products read and screened twice | Agent time (measured) | Calls to free models (tokens) | By hand at 1.2 min each (estimate) |
|---|---|---|---|---|
| Saved example in the live app (uptime monitoring, 15 Dec 2026, [public/runs/example.json](../public/runs/example.json)) | 40 | 6.5 min | 44 (95,829); 20 more refused by free per-minute limits and retried | about 48 min |
| Back-test, note-taking (16 Dec 2026, [evidence/runs/note-taking.json](../evidence/runs/note-taking.json)) | 58 | 10.8 min | 54 (85,305) | about 70 min |
| Back-test, wiki (16 Dec 2026, [evidence/runs/wiki.json](../evidence/runs/wiki.json)) | 57 | 6 h 4 min, almost all of it waiting for Groq's free daily request cap to refill | 52 (87,826) | about 68 min |

Back-test times and calls include the one baseline call each back-test run also makes. The wiki row is the honest worst case: on a day when the shared free quota is spent, a run waits rather than
failing, and the wait can be long. A judge can skip the queue with their own free Groq key.

The founder's own minutes (the blind check, and the optional old-way timing of two products) are measured
in the browser on every run and shown on the results screen and in the export. The saved run ships with
those empty, so whoever opens it times themselves.
