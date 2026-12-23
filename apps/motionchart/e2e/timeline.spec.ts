// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// S7 output: the playhead, the timecode and the hold zones agree by construction — the rendered bar is measured
// and compared with src/engine/timecode.ts at several frames and frame rates.
import { expect, test } from "@playwright/test";
import { FPS_SET, holdWidth, positionOf, rulerTicks, timecode } from "../src/engine/timecode";

const fps = (id: string) => FPS_SET.find((o) => o.id === id)!;

async function geometry(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const r = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
    const track = r(".tl-track");
    const head = r(".tl-playhead");
    return {
      trackLeft: track.left,
      trackWidth: track.width,
      playheadX: head.left + head.width / 2,
      fill: r(".tl-fill").width,
      holdIn: r(".tl-hold.head").width,
      holdOut: r(".tl-hold.tail").width,
      tc: document.querySelector('[data-testid="timecode"]')!.textContent,
      dur: document.querySelector(".tl-tc .dur")!.textContent,
      ruler: [...document.querySelectorAll(".tl-ruler span")].map((s) => s.textContent),
      frame: Number(document.querySelector(".tl-track")!.getAttribute("aria-valuenow")),
      // the inline fractions themselves: a denominator slip (n/N vs n/(N−1)) is under a pixel on screen
      fillStyle: (document.querySelector(".tl-fill") as HTMLElement).style.width,
      playheadStyle: (document.querySelector(".tl-playhead") as HTMLElement).style.left,
    };
  });
}

async function seekKeys(page: import("@playwright/test").Page, frame: number) {
  await page.getByRole("slider", { name: "Playhead" }).focus();
  await page.keyboard.press("Home");
  for (let i = 0; i < Math.floor(frame / 10); i++) await page.keyboard.press("Shift+ArrowRight");
  for (let i = 0; i < frame % 10; i++) await page.keyboard.press("ArrowRight");
}

for (const [id, frame] of [
  ["23.976", 348],
  ["30", 900],
  ["29.97df", 1797],
  ["25", 1],
] as const) {
  test(`${id} @ frame ${frame}: playhead, fill, timecode, holds and ruler all resolve from the frame math`, async ({
    page,
  }) => {
    await page.goto("/?sample=synthetic");
    await page.getByLabel("Frame rate").selectOption(id);
    const o = fps(id);
    const total = Math.round(60 * o.fps);
    await seekKeys(page, frame);
    const g = await geometry(page);
    const pos = positionOf(frame, total);
    console.log(
      `TIMELINE ${id} f=${frame} total=${total} tc=${g.tc} dur=${g.dur} playhead=${((g.playheadX - g.trackLeft) / g.trackWidth).toFixed(5)} expected=${pos.toFixed(5)}`,
    );
    expect(g.frame).toBe(frame);
    expect(g.tc).toBe(timecode(frame, o));
    expect(g.dur).toBe(`/ ${timecode(total, o)}`);
    expect(Math.abs(g.playheadX - (g.trackLeft + pos * g.trackWidth))).toBeLessThanOrEqual(1);
    expect(Math.abs(g.fill - pos * g.trackWidth)).toBeLessThanOrEqual(1);
    const exact = Number((pos * 100).toFixed(4));
    expect(Number.parseFloat(g.fillStyle)).toBe(exact);
    expect(Number.parseFloat(g.playheadStyle)).toBe(exact);
    const hin = Math.round(1.5 * o.fps);
    expect(Math.abs(g.holdIn - holdWidth(hin, total) * g.trackWidth)).toBeLessThanOrEqual(1);
    expect(Math.abs(g.holdOut - holdWidth(hin, total) * g.trackWidth)).toBeLessThanOrEqual(1);
    expect(g.ruler).toEqual(
      rulerTicks(total, o)
        .filter((t) => t.major)
        .map((t) => t.label),
    );
  });
}

test("holds typed in frames resize the zones to their true widths", async ({ page }) => {
  await page.goto("/?sample=synthetic");
  await page.getByLabel("Frame rate").selectOption("23.976");
  await page.getByLabel("Head hold, frames").fill("12");
  await page.getByLabel("Tail hold, frames").fill("24");
  const g = await geometry(page);
  expect(Math.abs(g.holdIn - holdWidth(12, 1439) * g.trackWidth)).toBeLessThanOrEqual(1);
  expect(Math.abs(g.holdOut - holdWidth(24, 1439) * g.trackWidth)).toBeLessThanOrEqual(1);
});

test("play advances the playhead; loop wraps; keyboard Space toggles", async ({ page }) => {
  await page.goto("/?sample=synthetic");
  await page.getByRole("slider", { name: "Playhead" }).focus();
  await page.keyboard.press("End");
  await page.keyboard.press("Space");
  await page.waitForTimeout(400);
  const f = Number(
    await page.getByRole("slider", { name: "Playhead" }).getAttribute("aria-valuenow"),
  );
  expect(f).toBeLessThan(100); // wrapped past the end to the start
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
});
