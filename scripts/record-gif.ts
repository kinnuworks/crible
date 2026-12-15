// Records the README's GIF: the saved run on the live app, walked at a pace a reader can follow.
// Prints the times (in seconds) where the slow parts start and end, so the fast labelling in
// between can be cut. Usage: npx tsx scripts/record-gif.ts [url]
import { chromium } from "@playwright/test";

const url = process.argv[2] ?? "https://crible-taupe.vercel.app";
const size = { width: 1280, height: 800 };

async function main() {
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: size, recordVideo: { dir: ".kit/gif-rec", size } });
const page = await context.newPage();
context.on("page", (p) => { if (p !== page) p.close(); });
const t0 = Date.now();
const marks: [string, number][] = [];
const mark = (name: string) => marks.push([name, (Date.now() - t0) / 1000]);
const wait = (ms: number) => page.waitForTimeout(ms);

await page.goto(`${url}/?saved=1`);
await page.getByText("3. You screen blind").waitFor();
await page.getByText("Loading the saved run").waitFor({ state: "detached" });
await wait(1500); // the recording runs a little behind the page
mark("intro");
await wait(4000);

// the first blind product, answered slowly
await page.locator("#blind").scrollIntoViewIfNeeded();
await page.evaluate(() => document.querySelector("#blind")?.scrollIntoView({ block: "start" }));
await wait(1500);
const rows = () => page.locator("#blind .flex.flex-wrap.items-center");
let n = await rows().count();
for (let r = 0; r < n; r++) { await rows().nth(r).getByRole("button").nth(r % 2).click(); await wait(700); }
await wait(1200);
mark("blind-end");

// the rest of the sample, fast (cut from the GIF)
const progress = page.getByText(/\d+ of \d+ done/);
const total = Number((await progress.textContent())!.match(/of (\d+) done/)![1]);
await page.getByRole("button", { name: "Next" }).click();
for (let i = 1; i < total; i++) {
  n = await rows().count();
  for (let r = 0; r < n; r++) await rows().nth(r).getByRole("button").nth(r % 2).click();
  if (i < total - 1) await page.getByRole("button", { name: "Next" }).click();
}
await page.getByRole("button", { name: /Show me where we split/ }).click();
await page.getByText(/agreed on \d+% of \d+/).first().waitFor();
await page.evaluate(() => window.scrollTo(0, 0));
await page.locator("#reveal, section").first().waitFor();
mark("reveal");
await page.evaluate(() => document.querySelector("[data-stage]")?.querySelector("ol.cr-steps")?.scrollIntoView({ block: "start" }));
await wait(3000);
await page.mouse.wheel(0, 500); await wait(2500);
await page.getByText("Final call:").first().scrollIntoViewIfNeeded();
await wait(800);
await page.getByText("Final call:").first().locator("..").getByRole("button", { name: "yes" }).click();
await page.getByPlaceholder("why? (kept in the export)").first().pressSequentially("pricing page lists small teams", { delay: 45 });
await wait(1500);
await page.getByRole("button", { name: "See my landscape" }).click();
await page.getByText(/meet all your criteria/).waitFor();
await page.evaluate(() => document.querySelector("ol.cr-steps")?.scrollIntoView({ block: "start" }));
await wait(3000);
await page.mouse.wheel(0, 500); await wait(2500);
mark("end");

const video = page.video();
await context.close();
await browser.close();
console.log(JSON.stringify({ video: await video?.path(), marks: Object.fromEntries(marks) }));
}

main().catch((e) => { console.error(e); process.exit(1); });
