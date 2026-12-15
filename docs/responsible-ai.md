# Responsible AI

## Data used
- Product names an AI model recalls from memory, used only as leads: each is labelled "named by an AI model from memory (not yet checked)" and goes through the same site read and quote check as every other candidate.
- Public web pages: search results (Tavily, Hacker News through the Algolia API) and each candidate product's own public site (read through Jina Reader).
- The founder's product line, known rivals and criteria. These stay in the founder's browser (localStorage). Our server receives them only for the step being run and keeps nothing; there is no database.
- No personal data of third parties is collected or stored. Candidates are companies and products. A page that happens to name a person is passed to the model as page text and not kept.

## Privacy
- API keys stay on the server. A judge can bring their own free Groq key; it is sent with each request in a header, used for that request, and never stored or logged by our code.
- Search queries go to Tavily and page URLs go to Jina Reader, under those services' own terms. Founders working on something confidential should word their product line with that in mind.

## Known limitations
- Coverage depends on what free web search indexes. Products with little English-language web presence are found less often.
- The agent reads one page per product (the site's homepage or the page linked from the result). A criterion that only a pricing or docs page answers may come back "unclear".
- Quote checking is textual: it proves the quoted words are on the page, not that the model read them the way a person would. The blind check exists to measure that second part.
- Free model quotas are small (on Groq's free tier, about 8,000 tokens a minute per model, and 200,000 tokens a day for the larger gpt-oss model). A full run takes several minutes and, on a busy day, may pause until the quota refills. The run resumes where it stopped.
- The agreement figures come from a sample of 15. Their intervals are wide, and the app shows them.

## Bias
- Search engines favour well-funded, well-linked products, so the agent will find established companies more reliably than new ones. The founder's own list of known rivals is always added, so a rival the founder already knows is never silently missing.
- The models are general-purpose and may lean toward US and English-language framing of a market.

## Failure cases we have seen
- A model names a product the result never mentions: code drops any name that does not appear in the result it cites.
- A model recalls a product that does not exist or names the wrong site: the site read fails or never names the product, so it is screened from snippets or not at all, and it never counts as found on its own word.
- A model's guessed website is wrong or parked: the read step rejects a page that never names the product and falls back to the search snippets, labelled as such.
- A model quotes words that are not on the page: the answer becomes "unclear" and the quote is not shown.
- The two screens disagree on most products for a vague criterion: shown as splits; the reveal step asks the founder to rewrite that criterion.
