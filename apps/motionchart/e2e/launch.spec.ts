// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// What a visitor from a link gets: a moving sample, a page that works on a phone, an export dialog that survives a browser
// with no encoder, and never someone else's sample over their own work.
import { type Page, expect, test } from "@playwright/test";

const title = (page: Page) => page.getByLabel("Title", { exact: true });

test("first visit: the economies sample loads and plays; with reduced motion it stays still", async ({
  page,
  browser,
}) => {
  await page.goto("/");
  await expect(title(page)).toHaveValue("The world's largest economies");
  await expect(page.getByTestId("source-sub")).toHaveText("46 rows · parsed clean");
  const tc = page.getByTestId("timecode");
  await expect.poll(() => tc.textContent()).not.toBe("00:00:00:00");
  const calm = await (await browser.newContext({ reducedMotion: "reduce" })).newPage();
  await calm.goto(page.url());
  await expect(calm.getByTestId("source-sub")).toHaveText("46 rows · parsed clean");
  await calm.waitForTimeout(500);
  await expect(calm.getByTestId("timecode")).toHaveText("00:00:00:00");
});

test("a sample link opens that sample, but never over a visitor's own edits", async ({ page }) => {
  await page.goto("/?sample=population");
  await expect(title(page)).toHaveValue("The most populous countries");
  await page.goto("/?sample=life");
  await expect(page.locator("canvas.stage")).toHaveAttribute("aria-label", /^Line reveal: 6 lines/);
  await title(page).fill("My own chart");
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("motionchart:autosave")))
    .toContain("My own chart");
  await page.goto("/?sample=population");
  await expect(title(page)).toHaveValue("My own chart");
  await expect(page.getByRole("alert")).toHaveText(
    "Opened your saved project, not the sample in the link.",
  );
  // the sample buttons ask before replacing it
  page.once("dialog", (d) => d.dismiss());
  await page.getByRole("button", { name: "Population" }).click();
  await expect(title(page)).toHaveValue("My own chart");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Population" }).click();
  await expect(title(page)).toHaveValue("The most populous countries");
});

test("a dropped CSV loads instead of the browser opening the file", async ({ page }) => {
  await page.goto("/?sample=synthetic");
  const dt = await page.evaluateHandle(() => {
    const d = new DataTransfer();
    d.items.add(new File(["Year,A,B\n2001,1,2\n2002,3,4\n"], "mine.csv", { type: "text/csv" }));
    return d;
  });
  await page.locator(".app").dispatchEvent("drop", { dataTransfer: dt });
  await expect(page.getByTestId("source-name")).toHaveText("mine.csv");
  await expect(page.getByTestId("source-sub")).toHaveText("2 rows · parsed clean");
});

test("a browser with no video encoder: the dialog opens, says why, and offers PNG", async ({
  page,
}) => {
  await page.addInitScript(() => Reflect.deleteProperty(window, "VideoEncoder"));
  await page.goto("/?sample=synthetic");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Export" });
  await expect(dialog.getByRole("radio", { name: /^MP4/ })).toBeDisabled();
  await expect(dialog.getByRole("radio", { name: /^WebM/ })).toBeDisabled();
  await expect(dialog.getByRole("radio", { name: /^PNG sequence/ })).toBeChecked();
  await expect(dialog.getByRole("button", { name: "Render" })).toBeEnabled();
});

for (const width of [320, 390, 768]) {
  test(`${width} px: the page explains itself, shows a video and does not scroll sideways`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Turn a table into a chart video",
    );
    await expect(page.locator("canvas")).toHaveCount(0);
    expect((await page.request.get("/samples/economies.mp4")).headers()["content-type"]).toBe(
      "video/mp4",
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  });
}

test("widening a narrow window opens the editor; shrinking it again keeps the work", async ({
  page,
}) => {
  await page.setViewportSize({ width: 600, height: 800 });
  await page.goto("/?sample=synthetic");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await title(page).fill("Still here");
  await page.setViewportSize({ width: 600, height: 800 });
  await expect(title(page)).toHaveValue("Still here");
});

const dropFile = async (page: Page, name: string, type: string, text: string) => {
  const dt = await page.evaluateHandle(
    ([n, t, body]) => {
      const d = new DataTransfer();
      d.items.add(new File([body!], n!, { type: t! }));
      return d;
    },
    [name, type, text],
  );
  await page.locator(".app").dispatchEvent("drop", { dataTransfer: dt });
};

test("dropping an image changes nothing; dropping a CSV over edited work asks first", async ({
  page,
}) => {
  await page.goto("/?sample=synthetic");
  await title(page).fill("Edited");
  await dropFile(page, "plate.png", "image/png", "not,a\ntable,1\n");
  await expect(page.getByRole("alert")).toHaveText("Drop a CSV, TSV or .mchart file.");
  await expect(title(page)).toHaveValue("Edited");
  await expect(page.getByTestId("source-sub")).toHaveText("20 rows · parsed clean");
  page.once("dialog", (d) => d.dismiss());
  await dropFile(page, "mine.csv", "text/csv", "Year,A,B\n2001,1,2\n2002,3,4\n");
  await expect(title(page)).toHaveValue("Edited");
});

test("a visitor's own data does not keep the sample's file name", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByLabel("Project name")).toHaveValue("largest-economies");
  await page.getByLabel("Paste your CSV").fill("Year,A,B\n2001,1,2\n2002,3,4\n");
  await expect(page.getByLabel("Project name")).toHaveValue("my-chart");
});

test("an unedited sample is not saved as if it were the visitor's work", async ({ page }) => {
  await page.goto("/");
  await expect(title(page)).toHaveValue("The world's largest economies");
  await page.waitForTimeout(1200); // twice the autosave delay
  expect(await page.evaluate(() => localStorage.getItem("motionchart:autosave"))).toBeNull();
});

test("an old browser with no encoder and no OffscreenCanvas: Export explains, the editor survives", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, "VideoEncoder");
    Reflect.deleteProperty(window, "OffscreenCanvas");
  });
  await page.goto("/?sample=synthetic");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Export" });
  await expect(dialog.getByText("This browser can't export.").first()).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Render" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(page.locator("canvas.stage")).toBeVisible();
});
