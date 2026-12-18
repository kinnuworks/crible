# AI Disclosure Statement

Every model and tool Crible uses runs on a free plan or is open-weight. No paid API is called.

## Models inside the agent

| Model | Provider and plan | Weights | Role in Crible |
|---|---|---|---|
| gpt-oss-120b (OpenAI) | Groq, free tier; the same model on Cloudflare Workers AI's free allocation when Groq's daily cap is reached | open-weight (Apache 2.0) | Screen A: answers every criterion for every product, with a quote. Also names competing products from memory as unchecked leads |
| Qwen3.8-27B (Alibaba) | Groq, free tier; the same model on Workers AI's free allocation | open-weight (see its model card) | Screen B: the second, independent screen, from another model family |
| gpt-oss-20b (OpenAI) | Groq, free tier; Workers AI as fallback | open-weight (Apache 2.0) | Writes search queries, names the products in search results, suggests a starter set of criteria, looks up sites for products named without a link |
| Nemotron 3.5 Super (NVIDIA) | OpenRouter, free model (`:free`), key with a $0 credit limit | free model; see its OpenRouter page | Fallback for screen A when Groq's free quota is used up |
| Gemma 4 31B and Gemma 4 26B (Google), Muse Ember 1.1 (Meta) | OpenRouter, free models | free models; see their OpenRouter pages | Fallbacks for screen B when Qwen's free quota on both hosts is used up, tried in this order: Gemma 4 31B, Muse Ember, Gemma 4 26B, then GLM 5.3 |
| GLM 5.3 (Zhipu) | OpenRouter, free model | free model; see its OpenRouter page | Fallback for the query and extraction work, and the last fallback for screen B |

Workers AI is reached through our own small Worker (`workers/crible-ai`), which accepts only the models above and only from Crible's server.

The two screens always come from different model families, so their mistakes are less likely to line up.
Every call is logged in the run (model, purpose, tokens, refused or not), and the app shows the totals
under each run.

## Tools inside the agent

| Tool | Plan | Role |
|---|---|---|
| Tavily Search API | free plan (1,000 credits a month) | web search for candidate products |
| Hacker News search (Algolia API) | free, no key | launch posts and discussions |
| Jina Reader | free, no key | reads each product's own site as text |

## Calls and tokens per run
Measured from saved runs (each run records every call):
- Example run (40 products, 3 criteria, 15 Dec 2026): 44 successful model calls and 95,829 tokens; 20 more calls were refused by free per-minute limits and retried. That run spanned code changes while we were building; a clean run's figures replace these once recorded.
- Roughly: 1 call for queries, 1 per 12 search results to name products, 1 to look up missing sites, and 1 per 3 products on each of the two screens.

## AI used to build Crible
The code, tests and documents were written with an AI coding assistant (Claude Code, by Anthropic), directed and reviewed by the team. The hackathon rules allow this and ask for it to be declared. No AI-generated content in the app is presented as human-written; quotes shown as evidence are checked in code against the source page.

## Open-source components
Crible is built on these existing open-source libraries, used as published: Next.js, React and React DOM (the app and its API routes), server-only (keeps server code out of the browser), Tailwind CSS (styles), TypeScript and tsx (language and scripts), ESLint (lint), Vitest (unit tests) and Playwright (the browser demo-path test). The search and page-reading services are Tavily's free plan, the Hacker News search API (Algolia) and the Jina reader. No template or starter project was used.
