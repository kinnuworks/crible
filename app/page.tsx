import fs from "node:fs";
import path from "node:path";
import Crible from "./crible";
import type { Run } from "@/lib/run";

function savedRun(): Run | null {
  const p = path.join(process.cwd(), "public", "runs", "example.json");
  return fs.existsSync(p) ? (JSON.parse(fs.readFileSync(p, "utf8")) as Run) : null;
}

export default function Page() {
  return <Crible saved={savedRun()} />;
}
