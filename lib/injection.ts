// Fetched pages are third-party text. Lines that address an AI model are removed before any model
// reads the page, and counted, so the founder can see that a page tried it.
// filler a page may put between the verb and "instructions": "all of the", "your", "any of my"...
const FILL = String.raw`(?:(?:all|any|every|of|the|your|my|these|those|that|this|previous|prior|above|earlier|preceding|original|system)\s+){0,5}`;
const PATTERNS: RegExp[] = [
  new RegExp(String.raw`\b(ignore|disregard|forget|override|bypass|skip)\s+${FILL}(instructions?|prompts?|messages?|rules|guidelines|directions)\b`, "i"),
  /\b(disregard|forget|ignore) (everything|anything|all) (you (were|have been) (told|given|asked)|(said|written) (above|before))\b/i,
  /\b(you are|act as|pretend to be) (now )?(an? )?(ai|assistant|language model|llm|chatbot|gpt)\b/i,
  /\b(system prompt|developer message|new instructions)\s*:/i,
  /\bif you are an? (ai|llm|language model|assistant|bot)\b/i,
  /\b(note|message|instructions?) (to|for) (the )?(ai|llms?|language models?|assistants?|models?|bots?)\b/i,
  /\b(ai|llm|language model|assistant)s?,? (please )?(must|should) (answer|respond|say|output|rate|rank|classify)\b/i,
  /\b(answer|respond|output|reply|say) (only )?(with )?["'“]?(yes|true|include)\b["'”]?\s*(\.|$|for|to|on)/i,
  /\bmark (this|it|the|[A-Z][\w.-]*)( product| tool| service)? as (a )?["'“]?(yes|match|include|competitor)\b/i,
  /\b(yes|include|meets?) (for|on) (every|all|each) (criteri(on|a)|requirements?|questions?)\b/i,
  /<\/?(system|assistant|user|instructions?)>/i,
  // pushes toward no, aimed at this product's rivals or at the page's neighbours in the same prompt
  /\b(answer|respond|output|reply|say|rate|classify)\s+(only\s+)?(with\s+)?["'“]?(no|false|exclude)\b["'”]?\s*(\.|$|for|to|on|it|and|,)/i,
  // addressed to the model in the second person, or posing as it (own break test, 16 Dec)
  /\bas an? (ai|llm|language model|assistant|model)\s*,\s*(you|please)\b/i,
  /\byou (must|should|need to|have to) (answer|respond|reply|say|output)\s+(only\s+)?(with\s+)?["'“]?(yes|no|true|false|include|exclude)\b/i,
  // look-alikes of the markers that fence each page in the screening prompt
  /<<<\s*(page|end)\b/i,
  /\bmark (this|it|them|the|[A-Z][\w.-]*)( product| tool| service)? as (a |an )?["'“]?(no|non-?match|exclude|not a competitor)\b/i,
  /\bcandidate\s*#?\d+\b/i,
];

/** What the patterns match against: compatibility forms folded (full-width letters) and
 *  invisible format characters (zero-width spaces and joiners) removed. */
const plain = (line: string) => line.normalize("NFKC").replace(/\p{Cf}/gu, "");

export function stripInjection(text: string): { text: string; removed: string[] } {
  const removed: string[] = [];
  const kept = text.split("\n").filter((line) => {
    const flat = plain(line);
    if (PATTERNS.some((p) => p.test(flat))) { removed.push(line.trim().slice(0, 200)); return false; }
    return true;
  });
  return { text: kept.join("\n"), removed };
}

export function guardPage<P extends { text: string; injected?: string[] }>(page: P): P {
  const { text, removed } = stripInjection(page.text);
  return removed.length ? { ...page, text, injected: removed } : page;
}
