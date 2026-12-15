import fs from "node:fs";
import path from "node:path";

// Development only: saves a finished run from the browser as a static demo run in public/runs/.
// In production this route always refuses.
export async function POST(req: Request) {
  if (process.env.NODE_ENV !== "development") return Response.json({ error: "not available" }, { status: 404 });
  const { name, run } = await req.json();
  if (!/^[a-z0-9-]{1,40}$/.test(name ?? "") || !run?.candidates) return Response.json({ error: "bad input" }, { status: 400 });
  const file = path.join(process.cwd(), "public", "runs", `${name}.json`);
  fs.writeFileSync(file, JSON.stringify(run));
  return Response.json({ saved: `public/runs/${name}.json`, bytes: fs.statSync(file).size });
}
