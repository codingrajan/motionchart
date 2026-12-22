// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import { describe, expect, it } from "vitest";
import { fetchSheet, sheetsCsvUrl } from "./sheets";

describe("Google Sheets publish-to-web URLs", () => {
  it("a published sheet URL becomes its CSV export, keeping the tab", () => {
    expect(
      sheetsCsvUrl("https://docs.google.com/spreadsheets/d/e/2PACX-abc/pubhtml?gid=42&single=true"),
    ).toEqual({
      ok: true,
      url: "https://docs.google.com/spreadsheets/d/e/2PACX-abc/pub?gid=42&single=true&output=csv",
    });
    expect(
      sheetsCsvUrl("https://docs.google.com/spreadsheets/d/e/2PACX-abc/pub?output=csv"),
    ).toEqual({
      ok: true,
      url: "https://docs.google.com/spreadsheets/d/e/2PACX-abc/pub?output=csv",
    });
  });
  it("an editor URL is named as not published, not fetched", () => {
    expect(sheetsCsvUrl("https://docs.google.com/spreadsheets/d/1AbC/edit#gid=0")).toEqual({
      ok: false,
      cause: "not public",
    });
  });
  it("any other URL is fetched as given (a CSV on the user's own host)", () => {
    expect(sheetsCsvUrl("https://example.org/data.csv")).toEqual({
      ok: true,
      url: "https://example.org/data.csv",
    });
    expect(sheetsCsvUrl("not a url")).toEqual({ ok: false, cause: "not a URL" });
  });
});

describe("fetchSheet names the failure cause (02-ux Z1)", () => {
  const res = (status: number, type: string, body = "a,b\n1,2") =>
    Promise.resolve(new Response(body, { status, headers: { "content-type": type } }));
  it("CSV comes back as text; the request carries no credentials", async () => {
    let init: RequestInit | undefined;
    const r = await fetchSheet("https://example.org/d.csv", (_u, i) => {
      init = i;
      return res(200, "text/csv; charset=utf-8");
    });
    expect(r).toEqual({ ok: true, text: "a,b\n1,2" });
    expect(init).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer" });
  });
  it("401/403 → not public; HTML → not CSV; a thrown fetch → network", async () => {
    expect(
      await fetchSheet("https://example.org/d.csv", () => res(403, "text/html")),
    ).toMatchObject({
      ok: false,
      cause: "not public",
    });
    expect(
      await fetchSheet("https://example.org/d.csv", () => res(200, "text/html", "<html>")),
    ).toMatchObject({
      ok: false,
      cause: "not CSV",
    });
    expect(
      await fetchSheet("https://example.org/d.csv", () =>
        Promise.reject(new TypeError("Failed to fetch")),
      ),
    ).toMatchObject({ ok: false, cause: "network" });
  });
});
