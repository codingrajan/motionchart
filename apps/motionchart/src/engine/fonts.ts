// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Rajan Agarwal
import narrowLatin from "@fontsource/archivo-narrow/files/archivo-narrow-latin-700-normal.woff2?url";
import narrowLatinExt from "@fontsource/archivo-narrow/files/archivo-narrow-latin-ext-700-normal.woff2?url";
import archivo400Latin from "@fontsource/archivo/files/archivo-latin-400-normal.woff2?url";
// Font gate (D-018: fonts gate frame 0). The canvas faces 03 names are bundled (@fontsource, OFL)
// and loaded explicitly; nothing draws until every face has loaded and document.fonts.check agrees.
// Host fonts never reach a frame, so golden pixels do not depend on what the machine has installed.
import archivoLatin from "@fontsource/archivo/files/archivo-latin-500-normal.woff2?url";
import archivo400LatinExt from "@fontsource/archivo/files/archivo-latin-ext-400-normal.woff2?url";
import archivoLatinExt from "@fontsource/archivo/files/archivo-latin-ext-500-normal.woff2?url";
import monoLatin from "@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2?url";
import monoLatinExt from "@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-ext-400-normal.woff2?url";
import instrumentLatin from "@fontsource/instrument-sans/files/instrument-sans-latin-700-normal.woff2?url";
import instrumentLatinExt from "@fontsource/instrument-sans/files/instrument-sans-latin-ext-700-normal.woff2?url";

// Unicode ranges copied from @fontsource 5.3.0's CSS (identical for all four families' latin and
// latin-ext subsets); latin-ext carries ₹ (U+20B9).
const LATIN =
  "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD";
const LATIN_EXT =
  "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF";

export interface CanvasFace {
  family: string;
  weight: number;
  // file: the package path of the woff2, pinned by sha256 in fonts.sha256.json (roles 6 + 7).
  sources: { subset: "latin" | "latin-ext"; url: string; range: string; file: string }[];
}

export const CANVAS_FACES: readonly CanvasFace[] = [
  {
    family: "Archivo Narrow",
    weight: 700,
    sources: [
      {
        subset: "latin",
        url: narrowLatin,
        range: LATIN,
        file: "@fontsource/archivo-narrow/files/archivo-narrow-latin-700-normal.woff2",
      },
      {
        subset: "latin-ext",
        url: narrowLatinExt,
        range: LATIN_EXT,
        file: "@fontsource/archivo-narrow/files/archivo-narrow-latin-ext-700-normal.woff2",
      },
    ],
  },
  {
    family: "Archivo",
    weight: 500,
    sources: [
      {
        subset: "latin",
        url: archivoLatin,
        range: LATIN,
        file: "@fontsource/archivo/files/archivo-latin-500-normal.woff2",
      },
      {
        subset: "latin-ext",
        url: archivoLatinExt,
        range: LATIN_EXT,
        file: "@fontsource/archivo/files/archivo-latin-ext-500-normal.woff2",
      },
    ],
  },
  {
    family: "Archivo",
    weight: 400,
    sources: [
      {
        subset: "latin",
        url: archivo400Latin,
        range: LATIN,
        file: "@fontsource/archivo/files/archivo-latin-400-normal.woff2",
      },
      {
        subset: "latin-ext",
        url: archivo400LatinExt,
        range: LATIN_EXT,
        file: "@fontsource/archivo/files/archivo-latin-ext-400-normal.woff2",
      },
    ],
  },
  {
    family: "IBM Plex Mono",
    weight: 400,
    sources: [
      {
        subset: "latin",
        url: monoLatin,
        range: LATIN,
        file: "@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2",
      },
      {
        subset: "latin-ext",
        url: monoLatinExt,
        range: LATIN_EXT,
        file: "@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-ext-400-normal.woff2",
      },
    ],
  },
  {
    // the watermark's face — the product's own type (03 §5), the only Motionchart element on the canvas
    family: "Instrument Sans",
    weight: 700,
    sources: [
      {
        subset: "latin",
        url: instrumentLatin,
        range: LATIN,
        file: "@fontsource/instrument-sans/files/instrument-sans-latin-700-normal.woff2",
      },
      {
        subset: "latin-ext",
        url: instrumentLatinExt,
        range: LATIN_EXT,
        file: "@fontsource/instrument-sans/files/instrument-sans-latin-ext-700-normal.woff2",
      },
    ],
  },
];

export class FontGateError extends Error {}

let gate: Promise<void> | null = null;

// fonts / FontFaceCtor are injectable for the unit test; the app passes nothing.
export function fontGate(
  fonts: FontFaceSet = document.fonts,
  FontFaceCtor: typeof FontFace = FontFace,
): Promise<void> {
  const run = async () => {
    for (const face of CANVAS_FACES) {
      for (const src of face.sources) {
        const ff = new FontFaceCtor(face.family, `url(${src.url})`, {
          weight: String(face.weight),
          unicodeRange: src.range,
        });
        fonts.add(ff);
        try {
          await ff.load();
        } catch (e) {
          throw new FontGateError(
            `${face.family} ${face.weight} (${src.subset}) failed to load: ${e}`,
          );
        }
      }
      if (!fonts.check(`${face.weight} 20px "${face.family}"`)) {
        throw new FontGateError(
          `${face.family} ${face.weight} loaded but document.fonts.check is false`,
        );
      }
    }
    await fonts.ready;
  };
  // The app shares one gate; injected (test) calls always run fresh.
  if (fonts !== (globalThis.document?.fonts as FontFaceSet | undefined)) return run();
  gate ??= run().catch((e) => {
    gate = null;
    throw e;
  });
  return gate;
}
