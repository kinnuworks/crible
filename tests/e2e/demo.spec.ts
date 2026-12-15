import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// Walks the saved example run the way a judge would: open it, screen the blind sample,
// see where founder and agent split, rewrite nothing, and download the landscape.
test("saved example: blind check, reveal, landscape, export", async ({ page }) => {
  await page.goto("/?saved=1");
  await expect(page.getByRole("heading", { name: "Crible" })).toBeVisible();
  await expect(page.getByText("3. You screen blind")).toBeVisible();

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
  await page.screenshot({ path: ".kit/shots/e2e-landscape.png", fullPage: true });
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download Markdown" }).click()]);
  expect(dl.suggestedFilename()).toBe("crible-landscape.md");
  const md = readFileSync(await dl.path(), "utf8");
  expect(md).toContain("Why: pricing page lists small teams");
});

test("the API refuses bad input without calling a model", async ({ request }) => {
  const r = await request.post("/api/screen", { data: { which: "A", product: "x", criteria: [], candidates: [] } });
  expect(r.status()).toBe(500);
  expect((await r.json()).error).toMatch(/No criteria/);
});
