# fixtures/motionchart

All data here is **invented**. Nothing is a real company, city figure, or measurement.

| file | label | made by | used by |
|---|---|---|---|
| `bar-race.csv` | SYNTHETIC — closed-form series, meaningless numbers | `node --experimental-strip-types fixtures/motionchart/generate.ts` from `apps/motionchart/src/data/barRace.ts` (`BAR_RACE_FIXTURE`, the S1 render-spike data) | S1 prop, S2 golden frames, S3 |
| `messy.csv` | SYNTHETIC — hand-written paste with defects on purpose | by hand; never regenerate or "clean" it | S4 data layer |

`apps/motionchart/src/data/fixtures.test.ts` ties `bar-race.csv` out to the generator and asserts every
defect in `messy.csv` is still present.

## messy.csv — the defects and what S4 must map them to

Long format: `Month, Region, Revenue (₹), Note` — 3 months × 4 regions, 12 data rows.

| defect | where | expected mapping |
|---|---|---|
| UTF-8 BOM, CRLF line endings | file | ignored; header reads `Month` |
| three date formats: `Jan 2024`, `2024-01-31`, `31/01/2024` (+ `February 2024`) | Month | one period per calendar month (2024-01, 2024-02, 2024-03) |
| ₹ with Indian grouping, optional space after ₹, decimals | Revenue | numbers: `"₹1,23,456"` → 123456, `"₹ 98,450.50"` → 98450.5, `"₹12,10,000"` → 1210000 |
| a value with no ₹ | Mar Mumbai | 140900; the column's ₹ format still holds |
| quoted field with a comma | `"Delhi, NCR"` | one region named `Delhi, NCR` |
| trailing whitespace | `Pune ` | trimmed to `Pune` (same series as `Pune`) |
| blank row | after the January block | skipped |
| missing value | Jan Bengaluru | a gap surfaced to the user, not a zero |
| free-text `Note` column | col 4 | not mapped to any role |

Result S4 must produce: 4 series (Mumbai, Pune, `Delhi, NCR`, Bengaluru) × 3 periods, one gap.
