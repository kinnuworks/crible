// Prints how much of the Tavily plan is used (numbers only; the key is never printed).
import "../tests/setup-env";

async function main() {
  const res = await fetch("https://api.tavily.com/usage", { headers: { Authorization: `Bearer ${process.env.TAVILY_API_KEY}` } });
  if (!res.ok) { console.log(`HTTP ${res.status}`); return; }
  const j = await res.json();
  const pick = (o: Record<string, unknown> | undefined) => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => typeof v === "number" || v === null));
  console.log(JSON.stringify({ key: pick(j.key), account: pick(j.account), plan: j.account?.current_plan ?? null }));
}
main();
