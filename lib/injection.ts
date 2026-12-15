// Fetched pages are third-party text. Lines that address an AI model are removed before any model
// reads the page, and counted, so the founder can see that a page tried it.
const PATTERNS: RegExp[] = [
  /\bignore (all |any )?(the )?(previous|prior|above|earlier) (instructions|prompts?|messages?)\b/i,
  /\bdisregard (all |any )?(the )?(previous|prior|above|earlier|your) (instructions|prompts?|rules)\b/i,
  /\b(you are|act as|pretend to be) (now )?(an? )?(ai|assistant|language model|llm|chatbot|gpt)\b/i,
  /\b(system prompt|developer message|new instructions)\s*:/i,
  /\bif you are an? (ai|llm|language model|assistant|bot)\b/i,
  /\b(ai|llm|language model|assistant)s?,? (please )?(must|should) (answer|respond|say|output|rate|rank|classify)\b/i,
  /\b(answer|respond|output|reply) (only )?with ["'“]?(yes|true|include)\b/i,
  /<\/?(system|assistant|user|instructions?)>/i,
];

export function stripInjection(text: string): { text: string; removed: string[] } {
  const removed: string[] = [];
  const kept = text.split("\n").filter((line) => {
    if (PATTERNS.some((p) => p.test(line))) { removed.push(line.trim().slice(0, 200)); return false; }
    return true;
  });
  return { text: kept.join("\n"), removed };
}

export function guardPage<P extends { text: string; injected?: string[] }>(page: P): P {
  const { text, removed } = stripInjection(page.text);
  return removed.length ? { ...page, text, injected: removed } : page;
}
