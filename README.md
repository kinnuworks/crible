# Crible

Crible finds every product that could compete with yours, checks each one against your own definition of a competitor with quotes from its own site, and then shows you where you and the agent disagree.

A competitor list is slow because someone has to open dozens of sites and decide, one by one, whether each product really competes. Crible does that reading and the first pass of judging. The founder decides what counts as a competitor and which rivals matter most, and labels a blind sample before seeing any of the agent's answers.

It runs only on free, open-weight models: gpt-oss on Groq's free tier and Cloudflare Workers AI's free allocation, and Qwen on Groq's free tier for the second, independent screen.

Live app: https://crible-taupe.vercel.app · Demo video: (link added at submission)

Documents the rubric asks for: [Architecture diagram](docs/architecture.md) · [AI Disclosure Statement](docs/ai-disclosure.md) · [Time-Saved Report](docs/time-saved.md) · [Human Judgment](docs/human-judgment.md) · [Responsible AI](docs/responsible-ai.md)

![The saved run: the intro, one product labelled blind, then the rows where the founder and the agent split](docs/media/crible-loop.gif)

## What a judge can check
- Time: Every run times the agent and the founder. The saved run: the agent worked 6.5 minutes on its own to read and screen 40 products. Before the blind check, the founder can screen two products the old way (open the site, decide); the results then use their own measured minutes per product instead of the published estimate. [Time-Saved Report](docs/time-saved.md)
- Budget: The saved run made 44 successful model calls, 95,829 tokens, all on free tiers; 20 more calls were refused by free per-minute limits and retried. Every run shows its own count at the foot of the page. [AI Disclosure Statement](docs/ai-disclosure.md)
- Human checkpoint: Criteria locked before results, a blind sample labelled before the agent's answers are shown, a final call with a written reason on every split. [Human Judgment](docs/human-judgment.md)
- Failure handling: A yes or no whose quote isn't on the page becomes "unclear". A page that never names the product falls back to labelled search snippets. Lines in a page addressed to AI models are removed and flagged. When one free host's quota runs out, the same model on a second free host takes over. Our own break test planted 9 pages that try to steer the answers: every planted line was removed and no quote shown was off its page; the one page that lied about itself in plain words still got through, which is what the founder's blind check is for. [Responsible AI](docs/responsible-ai.md)
- Abuse limits: Each request is charged for the searches and page reads it asks for (60 a minute per address, IPv6 grouped by /64), each server stops at 120 web searches a day, page reads go only to public web addresses, and each page sits between markers made fresh for every model call so it can't pose as another product. [Responsible AI](docs/responsible-ai.md)
- Tests: 121 unit tests, the browser demo path on the saved run, and the build run on every push (`.github/workflows/ci.yml`). Live tests against the free model hosts run locally with keys.
- Built with AI: The code and documents were written with an AI coding assistant, declared in the [AI Disclosure Statement](docs/ai-disclosure.md). At runtime Crible uses free-to-access models only. [Architecture diagram](docs/architecture.md)

## Try it in 30 seconds
1. Open the live app. It opens on a saved run (an uptime-monitoring product, 40 products read and screened twice).
2. Label a few products in the blind check: yes, no or "can't tell" for each criterion, from the same page text the agent read.
3. Press "Show me where we split" to see agreement per criterion and every product you and the agent read differently.
4. Or start your own run: describe your product, write three criteria, lock them, and wait a few minutes.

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
Requires Node 20+ and free keys: Groq (free tier), OpenRouter (free models, $0 credit limit) and Tavily (free plan). The second free host is a small Cloudflare Worker in `workers/crible-ai` on Workers AI's free allocation; deploy your own with `npx wrangler deploy` there and set `CRIBLE_AI_URL`, or leave it out and Crible uses the other hosts.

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
