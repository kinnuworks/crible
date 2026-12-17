export type Answer = "yes" | "no" | "unclear";
export type Criterion = { id: string; text: string };
export type SourceHit = { url: string; title: string; snippet: string; via: "web" | "hn" | "github" | "founder" | "model" };
export type Page = { url: string; title: string; text: string; ok: boolean; error?: string; fetchedAt: string; kind?: "site" | "snippets";
  /** lines addressed to an AI model, removed before any model read the page */
  injected?: string[] };
export type CriterionJudgement = { criterionId: string; answer: Answer; quote: string; quoteOk: boolean; note?: string;
  /** the model's own answer, before an unverified quote turned it into 'unclear' */
  claimed?: Answer;
  /** the page the quote came from, when it isn't the candidate's first page (a second look) */
  source?: string };
export type Screen = { model: string; family: string; judgements: CriterionJudgement[]; decision: "include" | "exclude" | "unclear" };
export type Candidate = {
  id: string; name: string; domain: string; url: string;
  hits: SourceHit[]; fromFounder: boolean;
  page?: Page; screenA?: Screen; screenB?: Screen;
  /** a second page from the product's own site, read when the first left criteria open */
  second?: { page: Page; criteria: string[]; screened?: { A?: boolean; B?: boolean } };
};
