import { readFileSync } from "node:fs";
import { join } from "node:path";
import Crible, { type Intro } from "./crible";
import { funnel, introProof, type Run } from "@/lib/run";

// Read once at build time: the saved run's summary ships with the page, the full run loads after.
function savedIntro(): Intro | undefined {
  try {
    const run = JSON.parse(readFileSync(join(process.cwd(), "public/runs/example.json"), "utf8")) as Run;
    const f = funnel(run);
    return { product: run.product, pages: f.pages, candidates: f.candidates, read: f.read, include: f.include, split: f.split, note: run.savedNote ?? "", proof: introProof(run) };
  } catch {
    return undefined; // no saved run: the app opens on a new run instead
  }
}

export default function Page() {
  return <Crible intro={savedIntro()} />;
}
