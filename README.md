# Motionchart

A browser editor that turns a pasted CSV into an animated chart and exports it as video. There is no server and no
account: your data stays in the browser. Created by [Rajan Agarwal](https://github.com/codingrajan).

**Use it at [motionchart.pages.dev](https://motionchart.pages.dev)**, in Chrome or Edge on a computer.

![A bar chart made with Motionchart: the world's largest economies](apps/motionchart/public/samples/share.png)

## What works

- **Bar race** in 16:9, 9:16 and 1:1, and **line reveal** in 16:9
- Pasted CSV, or a Google Sheet's "publish to web" CSV link. It copes with mixed date formats, currency signs and Indian
  digit grouping.
- Three motion styles, dark and light colours, and 23.976, 24, 25, 29.97 drop-frame, 30, 50 or 60 frames per second
- The current project saves itself in the browser. Save a `.mchart` file to keep more than one.
- Export as MP4 (H.264), WebM (VP9) or a ZIP of PNG frames
- Three sample charts made from World Bank data. Link to one with `?sample=gdp`, `?sample=population` or `?sample=life`.
- The preview and the export use the same drawing code, so frames match

For a transparent background, export the PNG sequence. WebM and MP4 exports are opaque.

## What is not built or not proven

- KPI counter and stacked area charts are not built. The spec describes four chart types; two exist.
- MP4 export was checked in Google Chrome on a Mac at every frame rate. It has not been checked on Windows. Some Chromium
  builds have no H.264 encoder; the export window says so and offers WebM or PNG.
- The editor needs a window at least 1024 pixels wide. Phones get a short page with a sample video instead.
- Exports have not been checked in every video editor.
- Export has only been tested in Chrome and Chromium. Other browsers are offered the formats they can make.
- The paid licence key described in the specs was never built and will not be. The app is open source.

## The corner mark

Exports carry a small `MOTIONCHART` mark. To export without it, set `watermark: false` in `apps/motionchart/src/project/derive.ts`.

## Run it

You need [Node.js](https://nodejs.org) 22.13 or newer and [pnpm](https://pnpm.io) 11.

```bash
git clone https://github.com/codingrajan/motionchart.git
cd motionchart
pnpm install
pnpm dev
```

Open the address it prints. A sample chart loads first.

## Test it

```bash
pnpm test         # unit tests
pnpm --filter motionchart exec playwright install chromium   # once
pnpm test:e2e     # browser tests
```

Two browser tests, `golden.spec.ts` and `lineGolden.spec.ts`, compare against pixels stored for Linux with Chromium 141.
On any other system they fail with "no golden for …". That is expected. To record your own first, run them once with
`UPDATE_GOLDEN=1`. See [docs/VERIFICATION.md](docs/VERIFICATION.md).

## Host your own copy

`pnpm build` writes a static site to `apps/motionchart/dist`. Any static host works. `public/_headers` sets the security
headers on Cloudflare Pages and Netlify; set the same ones yourself elsewhere. Change the three `motionchart.pages.dev`
addresses in `apps/motionchart/index.html` to yours, or link previews will point here.

`node scripts/fetch-samples.mjs` (in `apps/motionchart`) refreshes the sample data.

## Where things are

| Folder | Contents |
|---|---|
| `apps/motionchart/src/data` | CSV reading and column mapping |
| `apps/motionchart/src/engine` | Timeline, colours and drawing |
| `apps/motionchart/src/export` | WebM, MP4 and PNG-sequence writers |
| `apps/motionchart/src/project`, `apps/motionchart/src/ui` | Project file and editor |

## Documentation

- [Architecture](docs/motionchart/04-architecture.md) and [security and privacy](docs/motionchart/05-security-privacy.md): the working
  specs, including parts that were never built
- [What was tested](docs/VERIFICATION.md)
- [Codes in the comments](docs/REFERENCE-CODES.md), such as `D-050` and `04 §4`
- [Contributing](CONTRIBUTING.md) and [security](SECURITY.md)

## Licence and credit

Copyright 2026 Rajan Agarwal. Licensed under the [Apache License 2.0](LICENSE). You may use, change and sell it, including in
closed-source products. The software comes with no warranty.

**If you distribute this code or something built from it, you must** include the [LICENSE](LICENSE), keep the copyright lines
in the source files, include the attribution in [NOTICE](NOTICE), and say which files you changed.

**If you only run it as a hosted service, please credit it anyway:**

> Built with [Motionchart](https://github.com/codingrajan/motionchart) by [Rajan Agarwal](https://github.com/codingrajan).

[CREDITS.md](CREDITS.md) explains this in full. [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) lists what belongs to
others.

## Related projects

- [IMS Desk](https://github.com/codingrajan/ims-desk): GST invoice matching worklist
- [Proofline](https://github.com/codingrajan/proofline): design proofs through private links
- [Approvals](https://github.com/codingrajan/approvals): groundwork for approval chains in Slack
- [WholesaleLists](https://github.com/codingrajan/wholesalelists): wholesale price lists for Shopify
