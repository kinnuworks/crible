import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// Walks the saved example run the way a judge would: open it, screen the blind sample,
// see where founder and agent split, rewrite nothing, and download the landscape.
test("saved example: blind check, reveal, landscape, export", async ({ page }) => {
  await page.goto("/?saved=1");
  await expect(page.getByRole("heading", { name: "Crible" })).toBeVisible();
  await expect(page.getByText("3. You screen blind")).toBeVisible();
  // the first screen says how long the agent took and what it cost, from the saved run's log
  await expect(page.getByText(/The agent worked \d+(\.\d)? min, with \d+ calls to free models \([\d,]+ tokens\)/)).toBeVisible();

  // time two products the old way: the clock starts as their site opens and stops at the last answer
  page.context().on("page", (p) => p.close()); // the product's own site opens in a new tab; not needed here
  await page.getByRole("button", { name: "Time the old way" }).click();
  for (let k = 0; k < 2; k++) {
    await page.getByRole("button", { name: "Start the clock and open their site" }).first().click();
    const rows = page.locator("#stopwatch [data-criterion]");
    await expect(rows.first()).toBeVisible();
    const n = await rows.count();
    for (let r = 0; r < n; r++) await rows.nth(r).getByRole("button", { name: "yes" }).click(); // rows stay until the last answer
    await expect(page.getByText(/done in \d+ s/).nth(k)).toBeVisible();
  }

  // label every product in the blind sample, using the first answer button for each criterion
  const progress = page.getByText(/\d+ of \d+ done/);
  await expect(progress).toBeVisible();
  const total = Number((await progress.textContent())!.match(/of (\d+) done/)![1]);
  for (let i = 0; i < total; i++) {
    const rows = page.locator("#blind .flex.flex-wrap.items-center");
    const n = await rows.count();
    for (let r = 0; r < n; r++) await rows.nth(r).getByRole("button").nth(r % 2).click();
    if (i < total - 1) await page.getByRole("button", { name: "Next" }).click();
  }
  await page.getByRole("button", { name: /Show me where we split/ }).click();
  await expect(page.getByText(/agreed on \d+% of \d+/).first()).toBeVisible();
  // the founder makes the final call on one split and says why
  await page.getByText("Final call:").first().locator("..").getByRole("button", { name: "yes" }).click();
  await page.getByPlaceholder("why? (kept in the export)").first().fill("pricing page lists small teams");
  await page.screenshot({ path: ".kit/shots/e2e-reveal.png", fullPage: true });

  await page.getByRole("button", { name: "See my landscape" }).click();
  await expect(page.getByText(/meet all your criteria/)).toBeVisible();
  await expect(page.getByText(/excluded, each with a reason/)).toBeVisible();
  await expect(page.getByText(/Measured on you/)).toBeVisible();
  await page.screenshot({ path: ".kit/shots/e2e-landscape.png", fullPage: true });
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download Markdown" }).click()]);
  expect(dl.suggestedFilename()).toBe("crible-landscape.md");
  const md = readFileSync(await dl.path(), "utf8");
  expect(md).toContain("Why: pricing page lists small teams");
  expect(md).toContain("your own average over 2 product(s)");
});

test("the API refuses bad input without calling a model", async ({ request }) => {
  const r = await request.post("/api/screen", { data: { which: "A", product: "x", criteria: [], candidates: [] } });
  // a bad request is the caller's mistake: 400, not 500 (bug check 16 Dec), and no model call
  expect(r.status()).toBe(400);
  const j = await r.json();
  expect(j.error).toMatch(/No criteria/);
  expect(j.calls ?? []).toHaveLength(0);
});

test("a run in progress lists the products found so far, with where each came from", async ({ page }) => {
  await page.goto("/?state=running");
  const list = page.locator("#found");
  await expect(list.getByRole("heading", { name: /Found so far/ })).toBeVisible();
  await expect(list.locator("li").first()).toBeVisible();
  expect(await list.locator("li").count()).toBeGreaterThan(10);
  // every row names its source and its progress, so a founder can read the list before the screens finish
  await expect(list.getByText(/named by an AI model from memory|found in search|named by you/).first()).toBeVisible();
  await expect(list.getByText(/screened by both models|site read|reading/).first()).toBeVisible();
});
