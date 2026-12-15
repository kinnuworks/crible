// Words that two careful readers often apply differently. A hint before the lock, never a block.
const VAGUE: Record<string, string> = {
  small: "small by what measure: headcount, revenue, seats?",
  large: "large by what measure?",
  modern: "modern is a matter of taste; name the feature that makes it so",
  simple: "simple to whom? name what a user does not have to do",
  easy: "easy for whom? name the step it removes",
  affordable: "give a price ceiling, e.g. under $50 a month",
  cheap: "give a price ceiling, e.g. under $50 a month",
  popular: "popular by what count?",
  "best": "best by what test?",
  similar: "similar in what way? name the job it does",
  innovative: "name the capability instead",
  "ai-powered": "say what the AI does for the user",
  leading: "leading by what count?",
  good: "good at what?",
  many: "give a number",
  "a lot": "give a number",
  focused: "focused on which users or job?",
};

export function vagueWords(text: string): { word: string; hint: string }[] {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9\- ]/g, " ")} `;
  return Object.entries(VAGUE).filter(([w]) => t.includes(` ${w} `)).map(([word, hint]) => ({ word, hint }));
}
