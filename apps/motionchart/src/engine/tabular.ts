// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
// Tabular figures by layout (03 §5: values always tabular). Canvas 2D cannot switch on the font's
// tnum feature, so each digit gets a fixed cell as wide as the widest digit and is centred in it;
// other characters keep their own advance. measure is injected so the layout is pure and testable.
const DIGITS = "0123456789";

export interface TabularLayout {
  glyphs: { ch: string; x: number }[];
  width: number;
}

export function tabularLayout(text: string, measure: (s: string) => number): TabularLayout {
  const cell = Math.max(...[...DIGITS].map(measure));
  const glyphs: { ch: string; x: number }[] = [];
  let x = 0;
  for (const ch of text) {
    if (DIGITS.includes(ch)) {
      glyphs.push({ ch, x: x + (cell - measure(ch)) / 2 });
      x += cell;
    } else {
      glyphs.push({ ch, x });
      x += measure(ch);
    }
  }
  return { glyphs, width: x };
}
