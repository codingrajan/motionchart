# Motionchart — architecture (v1)

> **Read this first.** This is the working spec by [Rajan Agarwal](https://github.com/codingrajan), published so the code
> comments make sense. It describes the intended product, so parts of it were never built, including payments, backups
> and some tests. The [README](../../README.md) says what exists. Codes such as `D-028`, and files that are not in this
> repository, are explained in [REFERENCE-CODES.md](../REFERENCE-CODES.md).

Binding inputs: `01-prd.md` (+ round-2 amendments), `02-ux.md`, `03-design-system.md` (+ amendments — canvas/chrome token boundary, alpha integrity), D-017/018/019/025/028. Mockups are the visual contract; the D-018 determinism contract is the architectural law.

## 1. Context

**Actors:** one — the creator, in a Chromium-class browser (Firefox/Safari get the MP4-only feature-detected subset; mobile gets the marketing gate page).
**External systems:** Lemon Squeezy licence API (key validation, activation, deactivation — D-042), Razorpay payment page (₹ variant — link only), Google Sheets published-CSV URLs (plain fetch), Sentry (opt-in-safe, no user data). **No backend of ours. No accounts. No cloud storage** (D-017).

## 2. Containers (all in-browser)

```
React SPA (static hosting on Vercel)
├── Editor shell (panels, timeline, licence chrome)      — desk tokens; yellow rule per amendment
├── Data layer: CSV/Sheets parser (worker), column-role mapper, series registry (name-bound colours)
├── Chart runtime (THE product):
│   ├── archetype definitions (bar-race / line-reveal / KPI / stacked-area)
│   │   — each: layout(datum, t), per-preset layout variants (16:9 / 9:16 / 1:1)
│   ├── master timeline built pure from (data, config): buildTimeline(data, cfg) → tl
│   └── renderer: seek(t) → draw to canvas (2D) — one draw path for preview AND export (D-018)
├── Export engine (worker + OffscreenCanvas where available):
│   ├── frame loop: t = frame/fps → seek → rasterise
│   ├── WebCodecs VideoEncoder → webm-muxer (VP9+alpha) | mp4-muxer (H.264) (D-019)
│   ├── PNG-sequence path: canvas.toBlob per frame → zip (streamed) — the universal alpha path
│   └── per-format colour/range handling + correct codec-level derivation (D-028)
├── Licence module: LS API validate → localStorage cache + offline grace; watermark compositor
└── Persistence: localStorage autosave + .mchart file save/load (versioned schema)
```

## 3. Determinism contract (D-018 — enforced, not aspired)

- All motion flows from `buildTimeline(data, cfg)` — pure; no `Date.now`, no `Math.random` (seeded PRNG in cfg where variation is a feature).
- Preview plays the same timeline the exporter seeks; **no second code path**. Fonts (`document.fonts.ready` + uploaded FontFace loads) gate frame 0.
- **Golden-frame suite (CI):** fixture data × 4 archetypes × {t₀, t_mid, t_end} × {23.976, 30} → canvas pixel hash equality between "preview draw at t" and "export draw at t", and against checked-in goldens per Chromium version bump.
- **Alpha integrity (D-028):** the draw path takes `ground: 'transparent'|color` — nothing outside the user's content (no editor tokens, no separator paint in ground colour) is ever drawn when transparent; crossing-bar separation is a destination-out knockout. A CI test renders the overtake fixture transparent and asserts zero pixels of `--cv-*` editor colours in the output.

## 4. Export formats (per D-028 declarations)

| Format | Pipeline | Colour handling (stated in-modal) |
|---|---|---|
| WebM VP9 + alpha | VideoEncoder (alpha: keep) → webm-muxer | sRGB/709 tagged · full range · straight alpha; level derived from resolution/fps |
| MP4 H.264 | VideoEncoder → mp4-muxer | 8-bit 4:2:0 · limited range, flag written · rendered over the chosen solid ground |
| PNG sequence (ZIP) | toBlob per frame → streamed zip | straight alpha · sRGB chunk; `project_0001.png`; size estimate per-frame-sampled; quality slider inert (lossless) |

Status (MC-E-003 ruling, 2026-09-27): MP4 H.264 — **built; verified structurally; H.264 encode unverified**. The golden-frame suite in CI on pinned + latest Chromium (§3, risk 2) is **not in CI** until MC-E-001's owner approval.

Quality slider drives VP9/H.264 bitrate and the size estimate (format-bound). Cancel = abort controller through the frame loop; partial output discarded. Success action: re-save via File System Access handle when granted, else re-download ("Save again").

## 5. Data & licence model (local only)

`.mchart` (versioned JSON): data snapshot, column roles, archetype, cfg (palette by series name, type scale, ground, holds, fps, format prefs), brand assets as data-URLs (fonts embedded? — no: font files re-referenced by name with a re-attach prompt; embedding blows file size — the honesty line covers it). localStorage autosave keyed by project; "this browser only" copy everywhere (D-017). Licence: LS `licenses/validate` + `activate` + `deactivate` (2-machine; in-app "Deactivate this browser" frees a slot — D-042); a **licence file** `{key, instance_id}` is offered at activation and restores the activation after a cleared browser without spending a slot; cached `{key, status, expiry, checkedAt}`; offline grace 14 days with the chip state; watermark compositor active unless valid. Watermark & ticker are the dual-tone ground-aware treatments (amendment) — drawn by the same path in preview and export.

## 6. Sequences

```
First visit: sample dataset autoloads → timeline plays (reduced-motion: paused + play affordance)
Paste: worker parse → roles auto-map → registry binds colours by series name → timeline rebuilds
Export: modal (format/res/fps/quality/licence gate) → worker loop (progress = frames) →
        mux/zip → save; watermark baked on free tier; 4K gated on licence
Licence: key entry → LS validate → chip states (valid/invalid/offline-grace) → watermark off
Diagnostics: "Copy diagnostics" (export-modal failure states + Settings, 06 §4) → clipboard block:
             {app version, browser + version, OS, encoder availability, selected format/fps/size,
              licence state (not the key), last error, timestamp} — no CSV, no project content,
              no licence key (D-017 privacy line holds here too)
```

## 7. ADRs & risks

D-017 (no cloud), D-018 (determinism), D-019 (muxer libs), D-025 (conform layer, PNG path, palette contract), D-028 (alpha integrity, per-format colour, timeline arithmetic). **Risks:** (1) frame-loop throughput at 4K (OffscreenCanvas + worker; ≤2× realtime acceptance at 1080p30 — the M1 spike measures it); (2) VP9-alpha encoder availability/regressions across Chromium versions (golden suite in CI on pinned + latest Chromium); (3) memory on PNG-seq ZIP — ~1.68 GB (decimal) in memory for the 60s sample at 4K (role 4, corrected from a KiB/KB slip): stream to disk via File System Access where granted; otherwise a **stated in-memory ceiling** — frame count × sampled frame size shown before export starts, refuse above the ceiling rather than crash — with ZIP32 limits respected (D-042); (4) **host decoder support** for VP9-with-alpha — whether DaVinci Resolve (which builds, platforms, free vs Studio) decodes the alpha at all, not whether our muxer wrote it (S1 evidence item; the export card's Resolve destination ships only for builds that evidence lists; if none, the PNG sequence is the documented Resolve path and no third container is added — D-019 holds, D-042); (5) 29.97 DF timecode labelling (display-only convention; frame count never drops — unit-tested formatter).
