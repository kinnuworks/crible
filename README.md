# Crible

Crible finds every product that could compete with yours, checks each one against your own definition of a competitor with quotes from its own site, and then shows you where you and the agent disagree.

A competitor list is slow because someone has to open dozens of sites and decide, one by one, whether each product really competes. Crible does that reading and the first pass of judging. The founder decides what counts as a competitor and which rivals matter most, and labels a blind sample before seeing any of the agent's answers.

It runs only on free, open-weight models: gpt-oss on Groq's free tier and Cloudflare Workers AI's free allocation, and Qwen on Groq's free tier for the second, independent screen.

Live app: https://crible-taupe.vercel.app · Demo video: (link added at submission)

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
5. You label a blind sample of 15. Then Crible shows agreement per criterion with a 95% interval, and every split.
6. Rewrite a fuzzy criterion and only that criterion is checked again; the change is logged after the lock.
7. You get the funnel, the evidence table, your picks of the closest rivals, and a Markdown or CSV export.

## Run it yourself
Requires Node 20+ and free keys: Groq (free tier), OpenRouter (free models, $0 credit limit) and Tavily (free plan).

```bash
npm install
cp .env.example .env.local   # then add GROQ_API_KEY, OPENROUTER_API_KEY, TAVILY_API_KEY
npm run dev
```

Checks: `./check.sh` (types, lint, unit and live tests, the browser demo path).

## Required sections
- [AI Disclosure Statement](docs/ai-disclosure.md)
- [Time-Saved Report](docs/time-saved.md)
- [Human Judgment](docs/human-judgment.md)
- [Responsible AI](docs/responsible-ai.md)
- [Architecture](docs/architecture.md)
- [Evidence: back-test plan, fixed before any run](evidence/EVAL_PLAN.md)
