// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// What a narrow screen gets instead of the editor, which needs about 1024 px: what this is, a chart made with it, and a way
// to send the page to a computer.
import { useState } from "react";
import { BrandMark } from "./BrandMark";

export const REPO = "https://github.com/codingrajan/motionchart";
export const AUTHOR = "https://github.com/codingrajan";

export function PhoneView() {
  const [copied, setCopied] = useState<"no" | "yes" | "failed">("no");
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const url = location.origin + location.pathname;

  async function send() {
    if (navigator.share) {
      // closing the share sheet rejects; that is not an error
      await navigator.share({ title: "Motionchart", url }).catch(() => {});
      return;
    }
    await navigator.clipboard.writeText(url).then(
      () => setCopied("yes"),
      () => setCopied("failed"),
    );
  }

  return (
    <main className="phone">
      <BrandMark />
      <h1>Turn a table into a chart video</h1>
      <p>
        Paste a CSV, pick a style and export a video for X, Instagram or YouTube. It is free, needs
        no account, and your data stays in your browser.
      </p>
      <figure>
        <video
          src="/samples/economies.mp4"
          poster="/samples/economies.jpg"
          autoPlay={!calm}
          muted
          loop
          playsInline
          controls
          aria-label="Animated bar chart of the world's largest economies, 1980 to 2025"
        />
        <figcaption>
          Made with Motionchart. Adapted from{" "}
          <a href="https://datacatalog.worldbank.org/search/dataset/0037712">World Bank WDI</a>,{" "}
          <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>: selected countries,
          rescaled and rounded.
        </figcaption>
      </figure>
      <h2>Make your own on a computer</h2>
      <p>
        The editor needs a wider screen. Open this page in Chrome or Edge on a computer, or make
        this window wider.
      </p>
      <button type="button" className="btn-export" onClick={send}>
        Send the link to myself
      </button>
      <output className="note">
        {copied === "yes" && "Link copied."}
        {copied === "failed" && `Copy this address: ${url}`}
      </output>
      <p className="note">
        Free and open source. Made by <a href={AUTHOR}>Rajan Agarwal</a>.{" "}
        <a href={REPO}>Code on GitHub</a>
      </p>
    </main>
  );
}
