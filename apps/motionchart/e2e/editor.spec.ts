// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// S8 output: the editor shell on the real UI — paste → tune → export, autosave across a reload, .mchart save/open with
// whole-file refusal, the licence chip's four states, the one font preload, and series removal that keeps colours.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Page, expect, test } from "@playwright/test";

const messy = readFileSync(
  resolve(import.meta.dirname, "../../../fixtures/motionchart/messy.csv"),
  "utf8",
);

async function ready(page: Page) {
  await page.goto("/?sample=synthetic");
  await expect(page.getByTestId("source-sub")).toHaveText("20 rows · parsed clean");
  await expect(page.getByRole("button", { name: "Export", exact: true })).toBeEnabled();
}

test("paste → tune → export: messy.csv maps, the Design panel drives the file, WebM saves with the tuned length", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await ready(page);
  // 1. data
  await page.getByLabel("Paste your CSV").fill(messy);
  await expect(page.getByTestId("source-name")).toHaveText("Pasted table");
  await expect(page.getByTestId("source-sub")).toContainText("rows");
  const roles = page.locator(".map-chip");
  await expect(roles).toHaveText([/Region.*Label/, /Month.*Time/, /Revenue \(₹\).*Value/]);
  await expect(page.locator("canvas.stage")).toHaveAttribute(
    "aria-label",
    "Bar race: 4 series over 3 periods, Jan 2024 to Mar 2024",
  );
  // 2. tune
  await page.getByRole("radio", { name: /Snappy/ }).check();
  await expect(page.getByTestId("swap-ms")).toHaveText("540ms");
  await page.getByLabel("Duration, s").fill("10");
  await page.getByLabel("Title", { exact: true }).fill("Q1 revenue by region");
  await page.getByLabel("Project name").fill("q1-revenue");
  await page.getByLabel("Light #F5F4F0").check();
  await expect(page.getByTestId("timecode")).toBeVisible();
  await expect(page.locator(".tl-tc .dur")).toHaveText("/ 00:00:10:00");
  // 3. export
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Export" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("radio", { name: /^WebM/ }).check();
  const dl = page.waitForEvent("download", { timeout: 150_000 });
  await dialog.getByRole("button", { name: "Render" }).click();
  await expect(dialog.getByText("Don't close this tab")).toBeVisible();
  const file = await dl;
  expect(file.suggestedFilename()).toBe("q1-revenue.webm");
  const bytes = readFileSync((await file.path())!);
  expect([...bytes.subarray(0, 4)]).toEqual([0x1a, 0x45, 0xdf, 0xa3]); // EBML
  await expect(dialog.getByText(/Saved q1-revenue\.webm/)).toBeVisible();
  const decoded = await page.evaluate(
    ([b64]) => window.__mc.decodeSamples(b64!, "video/webm", 0, [[10, 10]]),
    [bytes.toString("base64")],
  );
  console.log(
    `EDITOR_EXPORT bytes=${bytes.length} duration=${decoded.duration} corner=${decoded.samples[0]}`,
  );
  expect(Math.abs(decoded.duration - 10)).toBeLessThan(0.05);
  // the Design panel's ground reached the file: the light ground decodes back at the corner
  const [r, g, b] = decoded.samples[0]!;
  expect(Math.max(Math.abs(r! - 245), Math.abs(g! - 244), Math.abs(b! - 240))).toBeLessThanOrEqual(
    2,
  );
});

test("transparent canvas: video cards refuse with the reason, PNG is chosen, the estimate shows, Cancel returns", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await ready(page);
  await page.getByLabel("Transparent").check();
  await page.getByLabel("Duration, s").fill("10");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Export" });
  await expect(dialog.getByRole("radio", { name: /^WebM/ })).toBeDisabled();
  await expect(dialog.getByRole("radio", { name: /^MP4/ })).toBeDisabled();
  await expect(dialog.getByText("Video renders over a solid ground").first()).toBeVisible();
  await expect(dialog.getByRole("radio", { name: /^PNG sequence/ })).toBeChecked();
  await expect(dialog.getByTestId("png-estimate")).toHaveText(
    /^300 frames × ~\d+ KB ≈ \d+ MB — held in memory, ceiling [\d,]+ MB$/,
  );
  await dialog.getByRole("button", { name: "Render" }).click();
  await expect(dialog.getByRole("progressbar", { name: "Export progress" })).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog.getByRole("button", { name: "Render" })).toBeVisible();
});

test("autosave: edits survive a reload, and the note says 'this browser only'", async ({
  page,
}) => {
  await ready(page);
  await page.getByLabel("Project name").fill("kept-across-reload");
  await page.getByLabel("Title", { exact: true }).fill("Survives a reload");
  await page.getByRole("radio", { name: /Documentary/ }).check();
  await page.getByLabel("Light #F5F4F0").check();
  await expect(page.getByTestId("autosave")).toHaveText(
    /^saved locally \d\d:\d\d — this browser only$/,
  );
  await page.reload();
  await expect(page.getByLabel("Project name")).toHaveValue("kept-across-reload");
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Survives a reload");
  await expect(page.getByTestId("swap-ms")).toHaveText("1000ms");
  await expect(page.getByLabel("Light #F5F4F0")).toBeChecked();
});

test(".mchart: Save writes a file that opens; a newer or damaged file is refused whole", async ({
  page,
}) => {
  await ready(page);
  await page.getByLabel("Project name").fill("saved-project");
  await page.getByRole("radio", { name: /Snappy/ }).check();
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save .mchart" }).click();
  const file = await dl;
  expect(file.suggestedFilename()).toBe("saved-project.mchart");
  const saved = JSON.parse(readFileSync((await file.path())!, "utf8"));
  expect(saved).toMatchObject({
    format: "mchart",
    version: 3,
    name: "saved-project",
    archetype: "bar-race",
  });

  // change the live project, then reopen the saved file: it comes back whole
  await page.getByLabel("Project name").fill("changed");
  await page.getByRole("radio", { name: /Broadcast/ }).check();
  const open = page.getByLabel("Open project file");
  await open.setInputFiles({
    name: "saved-project.mchart",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(saved)),
  });
  await expect(page.getByLabel("Project name")).toHaveValue("saved-project");
  await expect(page.getByTestId("swap-ms")).toHaveText("540ms");

  // newer: refused, nothing applied
  await open.setInputFiles({
    name: "future.mchart",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ ...saved, version: 4, name: "from-the-future" })),
  });
  await expect(page.getByRole("alert")).toHaveText(
    "Made with a newer Motionchart (file version 4; this one reads 3) — nothing was loaded.",
  );
  await expect(page.getByLabel("Project name")).toHaveValue("saved-project");

  // damaged: one bad field refuses the whole file
  await open.setInputFiles({
    name: "damaged.mchart",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({ ...saved, name: "half-applied?", motion: { preset: "warp", duration: 60 } }),
    ),
  });
  await expect(page.getByRole("alert")).toHaveText(
    /^This project file is damaged \(motion\.preset/,
  );
  await expect(page.getByLabel("Project name")).toHaveValue("saved-project");
});

test("fonts: exactly one preload (UI latin-600); chrome renders in MC UI Sans, never the canvas family", async ({
  page,
}) => {
  await ready(page);
  const preloads = await page.$$eval('link[rel="preload"][as="font"]', (ls) =>
    ls.map((l) => (l as HTMLLinkElement).href),
  );
  expect(preloads).toHaveLength(1);
  expect(preloads[0]).toMatch(/\/assets\/instrument-sans-latin-600-normal-[\w-]+\.woff2$/);
  const family = await page.locator(".topbar").evaluate((el) => getComputedStyle(el).fontFamily);
  console.log(`TOPBAR_FONT ${family}`);
  expect(family.startsWith('"MC UI Sans"')).toBe(true);
  await expect
    .poll(() => page.evaluate(() => document.fonts.check('600 13px "MC UI Sans"')))
    .toBe(true);
});

test("removing a series keeps every other series' colour, and Restore brings it back", async ({
  page,
}) => {
  await ready(page);
  const hexes = () => page.locator(".series-row .hx").allTextContents();
  const before = await hexes();
  await page.getByRole("button", { name: "Remove Series C" }).click();
  await expect(page.locator("canvas.stage")).toHaveAttribute("aria-label", /^Bar race: 9 series/);
  expect(await hexes()).toEqual(before);
  await page.getByRole("button", { name: "Restore Series C" }).click();
  await expect(page.locator("canvas.stage")).toHaveAttribute("aria-label", /^Bar race: 10 series/);
});

// S11 (MC-D-019): the Line reveal card is live. It draws the same data on the stage, forces 16:9 and says why the other
// aspects are off, takes its own holds, saves as .mchart v3 and survives a reload; Bar race comes back exactly.
test("line reveal: the card switches the stage, 9:16 and 1:1 are off with the reason, v3 saves it, bar race returns", async ({
  page,
}) => {
  await ready(page);
  const stage = page.locator("canvas.stage");
  await page.getByRole("radio", { name: "9:16" }).check();
  await page.getByRole("button", { name: /Line reveal/ }).click();
  await expect(page.getByRole("button", { name: /Line reveal/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(stage).toHaveAttribute(
    "aria-label",
    "Line reveal: 6 lines over 20 periods, 2006 to 2025",
  );
  await expect(page.getByRole("radio", { name: "16:9" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "9:16" })).toBeDisabled();
  await expect(page.getByRole("radio", { name: "1:1" })).toBeDisabled();
  await expect(page.getByTestId("aspect-note")).toHaveText("Line reveal is 16:9 only");
  // the Motion panel reads the line reveal's ease ramps by preset (0.6 / 0.35 / 1.0 s)
  await expect(page.getByTestId("ramp-ms")).toHaveText("600ms");
  await page.getByRole("radio", { name: /Snappy/ }).check();
  await expect(page.getByTestId("ramp-ms")).toHaveText("350ms");
  await page.getByRole("radio", { name: /Broadcast/ }).check();
  // the bar race's default holds become the line reveal's: 1.0 s in, 2.5 s out (60 s at 30 fps)
  await expect(page.locator(".tl-tc .dur")).toHaveText("/ 00:01:00:00");
  await page.getByLabel("Project name").fill("line-project");
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save .mchart" }).click();
  const saved = JSON.parse(readFileSync((await (await dl).path())!, "utf8"));
  expect(saved).toMatchObject({
    version: 3,
    archetype: "line-reveal",
    layout: { aspect: "16:9" },
    timeline: { holdIn: 1, holdOut: 2.5 },
  });
  // autosave is debounced: reload once it holds the line reveal
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem("motionchart:autosave")?.includes('"line-reveal"')),
    )
    .toBe(true);
  await page.reload();
  await expect(stage).toHaveAttribute("aria-label", /^Line reveal: 6 lines/);
  await page.getByRole("button", { name: /Bar race/ }).click();
  await expect(stage).toHaveAttribute("aria-label", /^Bar race: 10 series/);
  await expect(page.getByRole("radio", { name: "9:16" })).toBeEnabled();
  const dl2 = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save .mchart" }).click();
  const back = JSON.parse(readFileSync((await (await dl2).path())!, "utf8"));
  expect(back).toMatchObject({ archetype: "bar-race", timeline: { holdIn: 1.5, holdOut: 1.5 } });
});
