# Motionchart — security & privacy (v1)

> **Read this first.** This is the working spec by [Rajan Agarwal](https://github.com/codingrajan), published so the code
> comments make sense. It describes the intended product, so parts of it were never built, including payments, backups
> and some tests. The [README](../../README.md) says what exists. Codes such as `D-028`, and files that are not in this
> repository, are explained in [REFERENCE-CODES.md](../REFERENCE-CODES.md).

Binding inputs: `04-architecture.md` §1, §5 (no backend, no accounts, no cloud — D-017), `01-prd.md` F6, `02-ux.md` Z6, `docs/shared/stack.md`, `docs/shared/payments-and-mor.md`.

## 1. The security model is the architecture

**Your data never leaves the browser.** CSV data, uploaded fonts, logos, and the project file (`.mchart`) are read, held, and rendered entirely client-side — there is no upload step, because there is nowhere to upload to (D-017). This is stated as the headline because it is true at the code level, not a caveat-laden claim softened for marketing: no server ever receives a byte of a user's chart data.

**The honest caveat, stated with equal weight:** persistence is `localStorage` autosave plus manual `.mchart` save/load — "this browser only" (UX Z6). Clearing site data, a private window, or a different device loses the autosave copy; there is no account to recover it from and no cloud copy to restore. This is the same fact as the headline, read from the other side — nothing leaves the browser, so nothing is recoverable outside it either. Say both sentences together, always.

## 2. What does leave the browser (the complete list)

Four requests leave the browser — four calls the app makes on purpose, named in-product (design system §7 — specs, not adjectives) — plus the Razorpay payment page, which is a link the user follows, not a call we make. **(S3 amendment, MC-D-004, roles 6 + 7:** the two font-CDN rows below described the mockups' `<link>` tags; the app bundles its faces as same-origin assets instead, so they are struck. `scripts/check-dist.mjs` fails the build if `googleapis`/`gstatic` appears in `src/` or `index.html`. The UI face, Instrument Sans, lands at S8 under the same rule.)

| Call | Trigger | Exact payload | Destination |
|---|---|---|---|
| Licence activate | First key entry | `{license_key, instance_name}` (instance_name is a generated label, e.g. `browser-<uuid>` — never hostname, username, or OS string) → response returns `instance_id`, cached locally | Lemon Squeezy `licenses/activate` |
| Licence validate | App boot + periodic re-check | `{license_key, instance_id}` | Lemon Squeezy `licenses/validate` |
| Sheets fetch | User pastes a "publish to web" URL and clicks fetch | A plain `GET` of the user's own URL — no auth header, no cookie, nothing of ours attached | Whatever host the user's URL points to (normally Google) |
| Licence deactivate | User clicks "Deactivate this browser" (Settings / licence chip) — D-042 | `{license_key, instance_id}` | Lemon Squeezy `licenses/deactivate` |
| ~~Font stylesheet~~ | ~~struck S3~~ | Not in the shipped app: canvas faces are bundled, same-origin (MC-D-003/MC-D-004) | — |
| ~~Font files~~ | ~~struck S3~~ | Not in the shipped app: canvas faces are bundled, same-origin (MC-D-003/MC-D-004) | — |

Nothing else calls out. No analytics beacon, no telemetry ping on paste/tune/export, no font or logo *upload* endpoint (a user's own uploaded fonts and logos load via the browser's `FontFace` API from local bytes only — the app's own canvas faces are bundled same-origin assets, fetched from the app's own host, not uploaded).

**Sentry — on by default, scrubbed, one settings toggle to turn off.** A crash-reporting product with zero other error visibility (no server logs, no user reports beyond email) would otherwise fly blind — for a zero-ops product, "on by default" is the only way telemetry does its job at all. It stays consistent with the browser-only promise because it ships scrubbed: stack traces and error messages only, breadcrumbs limited to UI event names (no values), no CSV content, no project data, no licence key, IP truncated at Sentry's default. The toggle (Z6 settings) exists because a product that sells "your data never leaves the browser" should let the one exception be opted out of by anyone who wants zero network calls beyond licence checks — default-on for coverage, toggle for the buyer who wants the literal claim to hold with no exceptions.

## 3. PII: none in the app; one narrow DPDP surface on the ₹ rail (D-042)

There are no accounts, so there is no user table, no email, no password, no login history — nothing to leak because nothing is collected. Personal data changes hands only at purchase, on two rails that differ in law. **$ rail:** Lemon Squeezy is the merchant of record — it collects payment and billing details on its own checkout and issues the key; Motionchart's code never sees a name, email or card number, and the LS calls above carry a key and an instance id only. No compliance surface of ours: link LS's policy, don't restate it. **₹ rail:** the builder is the merchant (`payments-and-mor.md` §1) — the Razorpay page collects the buyer's name, email and payment reference, Razorpay notifies the builder, and the builder emails the key. That makes the builder a **data fiduciary under the DPDP Act 2023** for exactly that data, so the ₹ page carries the minimum surface, stated plainly: what is collected (name, email, Razorpay payment id), why (licence delivery, refunds, tax records), how long (**interim posture, D-065, pending the CA consult:** the sale record — name, payment id, amount, date — is kept 8 years, the longer of the Income-tax Act s.44AA and CGST s.36 horizons read conservatively; the key-delivery email and any support thread are deleted 90 days after the last message), the grievance contact (the builder's support address, answered within the statutory period), erasure on request except the tax record, the refund policy line and the EULA link. No analytics, no marketing use, no sharing beyond Razorpay. The app itself still holds nothing: the licence key is the only artefact that reaches it.

## 4. Secrets (build-time only — there is no server to hold a runtime secret)

| Key | Scope | Notes |
|---|---|---|
| `VITE_LS_STORE_ID` / `VITE_LS_PRODUCT_ID` | public, build-time | Lemon Squeezy checkout links are public URLs by design |
| `VITE_SENTRY_DSN` | public, build-time | Sentry DSNs are not secrets |

No `LS_API_KEY`, no webhook secret, no database URL, no service-role key — none exist because licence validation rides LS's **public** validate/activate API (no authenticated LS API key required for those two calls), and there is no webhook receiver (no backend to receive one into). Razorpay for the ₹ variant is a hosted payment page/link (architecture §1) — not an API integration — so it needs no key in this codebase at all; see the ops runbook for the manual fulfillment step that implies.

## 5. PCI scope

**None, trivially.** Card data never touches Motionchart code because Motionchart has no checkout code — LS Checkout and the Razorpay payment page are both fully hosted, off our surface entirely.

## 6. Threats

| Threat | Mitigation |
|---|---|
| Licence-key sharing | LS's own 2-machine activation limit, enforced honestly — this is the fairness mechanism, not a workaround to defeat |
| Pirated / cracked builds | Accepted openly, not fought: a client-side product's code is inspectable and copyable by anyone who tries. The licence is a fairness contract with the buyer who pays for a feature (watermark removal) and ongoing craft, not DRM — no obfuscation arms race, no server-side gate that would contradict "no backend" |
| XSS via pasted CSV content | CSV cells are never written via `innerHTML` or template-string HTML; the data panel's preview table and all canvas rendering are text-node/canvas draw calls only — a cell containing `<script>` renders as inert text |
| Malicious `.mchart` file | Parsed via a versioned JSON schema validator, not `eval`/`Function` — an unrecognized or malformed field is rejected with the "made with a newer/different Motionchart" message (UX §5), never partially trusted |
| Malicious font file | Loaded through the browser's native `FontFace` API, which is sandboxed by the browser itself (no custom font-parsing code of ours); a file that fails to parse surfaces the per-file "couldn't read this .otf" error (UX Z3), it does not crash or execute anything |
| Sheets URL pointing somewhere hostile | The fetch is a plain `GET` with no credentials attached and the response is parsed as CSV text only, never executed or rendered as HTML — a malicious response can at worst produce a garbled chart, not run code |

## 7. M2-equivalent checklist

- [x] Grep confirms no `innerHTML`/`dangerouslySetInnerHTML` path touches parsed CSV or Sheets data. (S8: `grep -rn "innerHTML\|dangerouslySetInnerHTML" apps/motionchart/src` → 0 lines; React text nodes only.)
- [x] `.mchart` loader has a unit test asserting a malformed/future-version file is rejected, never partially applied. (S8: `src/project/schema.test.ts`, 14 malformed cases + newer + not-mchart; the UI path in `e2e/editor.spec.ts`; MC-D-014.)
- [ ] Sentry `beforeSend` scrub verified: a manually-thrown error containing a fake CSV value never appears in the sent event.
- [ ] Sentry opt-out toggle persists (localStorage) and actually suppresses the SDK init, not just the UI state.
- [ ] LS activate/validate payloads inspected in the network tab match §2 exactly — no extra field added by an SDK default.
- [ ] `/privacy` states the "we don't collect your data; LS handles checkout" position in plain language, linking LS's policy rather than restating it.

## Judgment calls

1. **Sentry on-by-default, not opt-in.** A privacy-selling product pulling toward opt-in-by-default-off was the instinct; picked on-by-default-scrubbed-with-a-toggle instead, because a zero-ops solo product with no other error channel loses its only visibility if most users never opt in. The scrub is what makes "on" compatible with the browser-only claim — flag for revisit if usage data ever shows the toggle going unused (nobody finding it defeats the point of offering it).
2. **Razorpay as a bare payment page, not an integration**, was an architecture call (04 §1) this doc inherits rather than makes — it's the reason there's no Razorpay secret in §4, but it pushes ₹ licence fulfillment to a manual step, covered in the ops runbook rather than here.
3. **No DPDP/GDPR program was built**, on the reasoning that LS as MoR absorbs the entire purchase-time compliance surface and there's no other personal data in the product. This is a clean call given the facts, not a hedge — but it depends on LS's MoR status actually covering this the way `payments-and-mor.md` assumes (still a verify-before-M2 item there, inherited here by reference).
