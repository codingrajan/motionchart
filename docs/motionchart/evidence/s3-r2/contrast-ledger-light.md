# S3 round 2 — contrast ledger, light ground, S1 fixture (computed by `apps/motionchart/src/engine/ledger.test.ts`)

Ground #F5F4F0. Palette: mid #ED4E34 #918824 #239680 #228ADD #C15CD7 · ink #4C2D04 #103D04 #053942 #380C98 #67073A. Assignment by max-cut over on-screen adjacency (MC-D-004 Q2); a series keeps its slot on either ground.

| series | colour | vs ground |
|---|---|---|
| Series A | #053942 | 11.42:1 |
| Series B | #ED4E34 | 3.32:1 |
| Series C | #103D04 | 11.28:1 |
| Series D | #239680 | 3.32:1 |
| Series E | #4C2D04 | 11.33:1 |
| Series F | #C15CD7 | 3.30:1 |
| Series G | #918824 | 3.32:1 |
| Series H | #380C98 | 11.40:1 |
| Series I | #228ADD | 3.32:1 |
| Series J | #67073A | 11.44:1 |

**Worst member vs ground:** Series F 3.30:1.

**Worst pair in the set (abstract):** Series D / Series I 1.00:1.

**Worst pair that actually touches on screen** (both in the six slots, < 1.5 slots apart, any of 1,800 frames @30): Series D / Series I 1.00:1 over 22 frames @30: 877–898.

Touching pairs, worst first:

| pair | ratio | frames touching |
|---|---|---|
| Series D / Series I | 1.00:1 | 22 |
| Series G / Series I | 1.00:1 | 89 |
| Series D / Series G | 1.00:1 | 592 |
| Series B / Series D | 1.00:1 | 112 |
| Series B / Series I | 1.00:1 | 370 |
| Series B / Series G | 1.00:1 | 131 |
| Series C / Series E | 1.00:1 | 851 |
| Series F / Series G | 1.00:1 | 23 |
| Series A / Series E | 1.01:1 | 247 |
| Series A / Series C | 1.01:1 | 68 |
| Series B / Series C | 3.39:1 | 1192 |
| Series C / Series D | 3.40:1 | 295 |
| Series C / Series I | 3.40:1 | 438 |
| Series C / Series G | 3.40:1 | 174 |
| Series B / Series E | 3.41:1 | 632 |
| Series D / Series E | 3.41:1 | 606 |
| Series E / Series I | 3.41:1 | 287 |
| Series E / Series G | 3.41:1 | 863 |
| Series E / Series F | 3.43:1 | 116 |
| Series A / Series B | 3.44:1 | 1164 |
| Series A / Series D | 3.44:1 | 118 |
| Series A / Series I | 3.44:1 | 380 |
| Series A / Series G | 3.44:1 | 288 |

**Drawn order at frame 900 @30 (golden mid), top six, adjacent ratios:**

Series C #103D04 — 3.39:1 — Series B #ED4E34 — 3.41:1 — Series E #4C2D04 — 3.41:1 — Series G #918824 — 3.44:1 — Series A #053942 — 3.44:1 — Series I #228ADD

**Same-tier pairs in OKLab** (the amended rule's unit: ≥ 0.08, and separated by the 4 px channel when touching), closest first:

| tier | pair | ΔE_OK |
|---|---|---|
| ink | #103D04 / #053942 | 0.096 |
| ink | #4C2D04 / #103D04 | 0.102 |
| ink | #4C2D04 / #053942 | 0.117 |
| ink | #4C2D04 / #67073A | 0.129 |
| mid | #918824 / #239680 | 0.131 |
| mid | #239680 / #228ADD | 0.158 |
| ink | #053942 / #67073A | 0.178 |
| ink | #053942 / #380C98 | 0.187 |
| ink | #380C98 / #67073A | 0.199 |
| mid | #ED4E34 / #918824 | 0.200 |
| mid | #228ADD / #C15CD7 | 0.212 |
| ink | #103D04 / #67073A | 0.219 |
| mid | #ED4E34 / #C15CD7 | 0.234 |
| ink | #4C2D04 / #380C98 | 0.254 |
| mid | #918824 / #228ADD | 0.258 |
| ink | #103D04 / #380C98 | 0.280 |
| mid | #239680 / #C15CD7 | 0.292 |
| mid | #ED4E34 / #239680 | 0.293 |
| mid | #918824 / #C15CD7 | 0.303 |
| mid | #ED4E34 / #228ADD | 0.337 |

Colour rule (03 §5 as amended by the MC-E-002 ruling, 2026-09-27): every member ≥ 3:1 against its ground; every cross-tier pair ≥ 3:1; every same-tier pair ≥ 0.08 OKLab and separated by the 4 px knockout channel when touching (real transparency, never ground paint). Grey is reserved for an Others bucket and is not one of the ten.
