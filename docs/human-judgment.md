# Human judgment: what the agent does, what the founder decides, and why

| Step | The agent does | The founder decides | Why it is the founder's call |
|---|---|---|---|
| Criteria | Offers a starter set of three criteria, only if asked | Writes or edits every criterion, then locks them (time and SHA-256 fingerprint) before any result exists | What counts as a competitor is a strategy choice. Writing it before seeing results stops the list from being bent to fit a story afterwards. |
| Search and read | Writes the search queries, searches the web and Hacker News, names the products in each result, reads each product's own site | Nothing; every query and source is listed | This is the slow, mechanical part, and it is checkable: every candidate links back to the result that named it. |
| Screening | Two models from different families answer every criterion for every product, each with a quote from the product's page. Code checks each quote against the page; a yes or no without a matching quote becomes "unclear". | Nothing yet | The agent only claims what the page shows. Where the two models disagree, it says so instead of picking one. |
| Blind check | Draws a sample of 15 products across its own verdicts and hides its answers | Answers every criterion for each sampled product from the same evidence | This is the human checkpoint. It measures how far to trust the agent's other answers on this run, criterion by criterion, before the founder sees what the agent said. |
| Reveal | Shows agreement per criterion with a 95% interval, and every product where founder and agent split, with the agent's quote | Rewrites any criterion that the splits show is fuzzy; the agent re-checks only that criterion, and the change is logged after the lock | A criterion that two careful readers apply differently is a problem with the criterion, not with either reader. |
| Landscape | Shows the funnel (pages found, products named, sites read, included, excluded, split) and the evidence table | Picks the one to three closest rivals and any substitutes, names the status quo, decides every split | Which rival matters most depends on the founder's positioning, which no web page states. |

The founder's own labels always override the agent's. The export says which answers came from the founder and which from the agent.
