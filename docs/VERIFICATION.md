# What was tested

These checks ran on 22 December 2026 in a fresh copy of this repository, on one Apple Silicon Mac with no service keys. They
show that the code does what its own tests expect, not that it works with real files, accounts or users.

| Check | Result |
|---|---|
| Unit tests (`pnpm test`) | 439 passed |
| Browser tests (`pnpm test:e2e`) | 31 passed, 2 failed (see below) |
| Install, lint and build | Passed |
| `gitleaks` scan for secrets | None found |

**The two failures are expected on a Mac.** `golden.spec.ts` and `lineGolden.spec.ts` compare against pixels stored for
Linux with Chromium 141, and the Mac run had no stored pixels to compare with. The part of those tests that checks preview
against export passed.

## Changed for this release

The GSAP library supplied the easing curves. It was replaced with a small file, `apps/motionchart/src/engine/ease.ts`,
because GSAP's licence is not an open-source one. All 78 stored test frames came out pixel for pixel the same with both.

## Added on 23 December 2026

- MP4 export failed at 23.976 and 29.97 frames per second. It now works. `scripts/verify-mp4.mjs` exported real H.264 files
  in Google Chrome on a Mac at all seven frame rates; `ffprobe` read the right rate and frame count from each one, and
  `ffmpeg` decoded each one without errors.
- 451 unit tests passed. 39 browser tests passed and the same 2 failed, for the reason above.

## Not tested

- Exported files in every video editor
- Windows, or exporting in any browser other than Chrome and Chromium
- Real users, or an outside security review
