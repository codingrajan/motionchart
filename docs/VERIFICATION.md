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

## Not tested

- H.264 video encoding, beyond the structure of the file
- Exported files in every video editor
- Windows, or any browser other than Chromium
- Real users, or an outside security review
