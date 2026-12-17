# Architecture

Crible has no database. The run lives in the founder's browser, and each server route does one
small step and returns. Nothing the founder types is stored on our server, and when a free
model's per-minute limit is reached the run pauses where it is and resumes from the browser.

```mermaid
flowchart LR
  subgraph Browser["Founder's browser (the run lives here, in localStorage)"]
    S1["1. Product line, known rivals,<br/>inclusion criteria<br/>(locked: time + SHA-256)"]
    S5["5. Blind check:<br/>founder labels a sample<br/>without seeing the agent's answers"]
    S6["6. Reveal: agreement per criterion,<br/>every split; rewrite a criterion"]
    S7["7. Funnel, evidence table,<br/>founder picks closest rivals;<br/>Markdown / CSV export"]
  end
  subgraph Server["Next.js routes on Vercel (stateless, keys stay here)"]
    P["/api/plan<br/>write search queries"]
    G["/api/gather<br/>web + Hacker News search"]
    X["/api/extract<br/>name products in each result"]
    W["/api/websites<br/>find sites named without a link"]
    R["/api/read<br/>read each product's own site;<br/>reject pages that never name it"]
    SA["/api/screen A<br/>model family 1"]
    SB["/api/screen B<br/>model family 2"]
    L["Second look: a product whose page left a<br/>criterion open, with no quoted 'no', gets one<br/>more page from its own site (/api/read),<br/>screened again on the open criteria only"]
    Q{{"Quote check in code:<br/>a yes/no whose quote is not<br/>on the page becomes 'unclear'"}}
  end
  subgraph Free["Free services only"]
    GQ["Groq free tier<br/>gpt-oss-120b, gpt-oss-20b, qwen3.8-27b"]
    OR["OpenRouter :free models<br/>(fallback when Groq's quota runs out)"]
    TV["Tavily search (free plan)"]
    HN["HN Algolia API (no key)"]
    JR["Jina Reader (no key)"]
  end
  S1 --> P --> G --> X --> W --> R
  R --> SA & SB
  SA --> Q
  SB --> Q
  Q --> L
  L -- "open criteria only" --> SA & SB
  Q --> S5 --> S6
  S6 -- "re-check only the edited criterion" --> SA & SB
  S6 --> S7
  P & X & W & SA & SB --> GQ
  GQ -. "quota refused" .-> OR
  G --> TV & HN
  R --> JR
```

The two screens never see each other's answers. The agent calls a criterion "yes" or "no" only when
both screens agree and each answer carries a quote found on the product's own page; anything else is
shown as a split for the founder to decide. When the first page leaves a criterion open, the agent reads
one more page from the product's own site before it hands the question to the founder; a quote from
that page names the page it came from.
