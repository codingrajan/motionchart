# S3 round 2 — contrast ledger, dark ground, S1 fixture (computed by `apps/motionchart/src/engine/ledger.test.ts`)

Ground #0B0B0E. Palette: light #FBB7A8 #CFCA86 #39DFBE #9BCBFB #EEB3FB · deep #925B10 #28780F #127181 #6551D9 #C12373. Assignment by max-cut over on-screen adjacency (MC-D-004 Q2); a series keeps its slot on either ground.

| series | colour | vs ground |
|---|---|---|
| Series A | #127181 | 3.47:1 |
| Series B | #FBB7A8 | 11.64:1 |
| Series C | #28780F | 3.54:1 |
| Series D | #39DFBE | 11.67:1 |
| Series E | #925B10 | 3.49:1 |
| Series F | #EEB3FB | 11.68:1 |
| Series G | #CFCA86 | 11.65:1 |
| Series H | #6551D9 | 3.49:1 |
| Series I | #9BCBFB | 11.54:1 |
| Series J | #C12373 | 3.51:1 |

**Worst member vs ground:** Series A 3.47:1.

**Worst pair in the set (abstract):** Series D / Series F 1.00:1.

**Worst pair that actually touches on screen** (both in the six slots, < 1.5 slots apart, any of 1,800 frames @30): Series B / Series G 1.00:1 over 131 frames @30: 1010–1140.

Touching pairs, worst first:

| pair | ratio | frames touching |
|---|---|---|
| Series B / Series G | 1.00:1 | 131 |
| Series D / Series G | 1.00:1 | 592 |
| Series F / Series G | 1.00:1 | 23 |
| Series B / Series D | 1.00:1 | 112 |
| Series A / Series E | 1.01:1 | 247 |
| Series B / Series I | 1.01:1 | 370 |
| Series G / Series I | 1.01:1 | 89 |
| Series D / Series I | 1.01:1 | 22 |
| Series C / Series E | 1.02:1 | 851 |
| Series A / Series C | 1.02:1 | 68 |
| Series C / Series I | 3.26:1 | 438 |
| Series B / Series C | 3.29:1 | 1192 |
| Series C / Series G | 3.29:1 | 174 |
| Series C / Series D | 3.30:1 | 295 |
| Series E / Series I | 3.31:1 | 287 |
| Series A / Series I | 3.33:1 | 380 |
| Series B / Series E | 3.34:1 | 632 |
| Series E / Series G | 3.34:1 | 863 |
| Series D / Series E | 3.35:1 | 606 |
| Series E / Series F | 3.35:1 | 116 |
| Series A / Series B | 3.36:1 | 1164 |
| Series A / Series G | 3.36:1 | 288 |
| Series A / Series D | 3.37:1 | 118 |

**Drawn order at frame 900 @30 (golden mid), top six, adjacent ratios:**

Series C #28780F — 3.29:1 — Series B #FBB7A8 — 3.34:1 — Series E #925B10 — 3.34:1 — Series G #CFCA86 — 3.36:1 — Series A #127181 — 3.33:1 — Series I #9BCBFB

**Same-tier pairs in OKLab** (the amended rule's unit: ≥ 0.08, and separated by the 4 px channel when touching), closest first:

| tier | pair | ΔE_OK |
|---|---|---|
| light | #FBB7A8 / #CFCA86 | 0.101 |
| light | #FBB7A8 / #EEB3FB | 0.121 |
| light | #9BCBFB / #EEB3FB | 0.121 |
| light | #CFCA86 / #39DFBE | 0.140 |
| light | #39DFBE / #9BCBFB | 0.142 |
| deep | #28780F / #127181 | 0.152 |
| light | #FBB7A8 / #9BCBFB | 0.159 |
| deep | #925B10 / #28780F | 0.161 |
| light | #CFCA86 / #9BCBFB | 0.165 |
| deep | #925B10 / #127181 | 0.185 |
| deep | #127181 / #6551D9 | 0.192 |
| light | #CFCA86 / #EEB3FB | 0.196 |
| deep | #925B10 / #C12373 | 0.196 |
| light | #FBB7A8 / #39DFBE | 0.213 |
| deep | #6551D9 / #C12373 | 0.235 |
| light | #39DFBE / #EEB3FB | 0.246 |
| deep | #127181 / #C12373 | 0.275 |
| deep | #925B10 / #6551D9 | 0.294 |
| deep | #28780F / #6551D9 | 0.338 |
| deep | #28780F / #C12373 | 0.340 |

Colour rule (03 §5 as amended by the MC-E-002 ruling, 2026-09-27): every member ≥ 3:1 against its ground; every cross-tier pair ≥ 3:1; every same-tier pair ≥ 0.08 OKLab and separated by the 4 px knockout channel when touching (real transparency, never ground paint). Grey is reserved for an Others bucket and is not one of the ten.
