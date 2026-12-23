# Third-party notices

## Files included in this repository

| What | Where | Licence |
|---|---|---|
| Licence texts for the fonts and muxers Motionchart bundles | `apps/motionchart/public/licenses/` | The texts of the licences below |
| Sample data: GDP, population and life expectancy for selected countries, rescaled and rounded | `apps/motionchart/src/data/samples/`, and the pictures and video in `apps/motionchart/public/samples/` | World Bank, [World Development Indicators](https://datacatalog.worldbank.org/search/dataset/0037712), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

The fonts keep their own licence. It does not allow selling the font files on their own.

## Packages installed from npm

`pnpm install` downloads these under their own licences. They are not part of this repository. List them all with
`pnpm licenses list`. These need more than a glance before you redistribute a build:

| Package | Used by | Licence |
|---|---|---|
| `lightningcss` | Build tool for CSS | MPL-2.0 |
| `webm-muxer`, `mp4-muxer` | Motionchart export | MIT |
| `@fontsource/*` (Archivo, Archivo Narrow, IBM Plex Mono, Instrument Sans) | Motionchart | SIL OFL 1.1 |

The rest are under MIT, ISC, BSD, Apache-2.0, 0BSD or the Unlicense.

## Names

Google and other names belong to their owners. This project is not affiliated with, endorsed by
or certified by any of them.
