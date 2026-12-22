// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Sheets / URL source (02-ux Z1, 05 §2): the only network call the data layer makes — a plain GET of
// the user's own URL, no credentials, no referrer. Failures are named by cause so the panel can say
// "not public / not CSV / network" with the publish-to-web how-to.
export type SheetsUrl =
  | { ok: true; url: string }
  | { ok: false; cause: "not public" | "not a URL" };

export function sheetsCsvUrl(input: string): SheetsUrl {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return { ok: false, cause: "not a URL" };
  }
  if (u.hostname !== "docs.google.com" || !u.pathname.startsWith("/spreadsheets/")) {
    return { ok: true, url: u.toString() };
  }
  const pub = /^\/spreadsheets\/d\/e\/([^/]+)\/pub(?:html)?$/.exec(u.pathname);
  if (!pub) return { ok: false, cause: "not public" };
  u.pathname = `/spreadsheets/d/e/${pub[1]}/pub`;
  u.hash = "";
  u.searchParams.set("output", "csv");
  return { ok: true, url: u.toString() };
}

export type Fetched =
  | { ok: true; text: string }
  | { ok: false; cause: "not public" | "not CSV" | "network"; detail: string };

export async function fetchSheet(
  url: string,
  fetchImpl: (u: string, init: RequestInit) => Promise<Response> = fetch,
): Promise<Fetched> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "follow",
    });
  } catch (e) {
    return { ok: false, cause: "network", detail: String(e) };
  }
  if (res.status === 401 || res.status === 403 || res.status === 404) {
    return { ok: false, cause: "not public", detail: `HTTP ${res.status}` };
  }
  if (!res.ok) return { ok: false, cause: "network", detail: `HTTP ${res.status}` };
  const type = res.headers.get("content-type") ?? "";
  if (!/text\/(csv|plain|tab-separated-values)/.test(type)) {
    return { ok: false, cause: "not CSV", detail: type || "no content-type" };
  }
  return { ok: true, text: await res.text() };
}
