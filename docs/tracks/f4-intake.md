# F4 — Email or file intake (track notes)

## What was built
- **A1 Batch upload and parse.** Staff upload a CSV; each row is parsed, validated against the Personal Loan (`PL-STD`) limits and matched to an existing applicant by name (case and spacing ignored) + exact date of birth. Every row's outcome is stored in `intake_rows`; the batch keeps the counts in `intake_batches`.
- **A2 Drafts, duplicates, consent.** A valid row creates a `DRAFT` with channel `INTAKE` via `ApplicationsService.insertDraft`, **without consent** (`consentVersion`/`consentGivenAt` null). Duplicate rule (PRD INT-007): an open application (any status except WITHDRAWN, DECLINED, AUTO_DECLINED, DISBURSED) for the same applicant + product → row `DUPLICATE` pointing at that application, no draft. This also catches a repeat of the same borrower later in the same file. The applicant row is locked while checking, so two parallel uploads can't both create a draft. Consent is recorded with `POST /applications/:id/consent`; submit refuses a draft without consent (409).
- **A3 UI.** `/intake` ("Email and file intake", nav for LOAN_OFFICER and BRANCH_OFFICER): file picker with a red `*`, upload, results table per row (created / duplicate / invalid with reasons, link to the draft or the matching open application), batch history (click to reopen a batch). On a draft without consent the case page shows "Record borrower consent" (confirm dialog), and Submit stays disabled until it is recorded. Case header shows "Email or file intake" for the channel.
- Sample file: `docs/samples/intake-sample.csv` (3 created, 1 duplicate, 3 invalid on a fresh seed).

## Endpoints
| Method | Path | Roles | Notes |
|---|---|---|---|
| POST | `/intake/batches` | LOAN_OFFICER, BRANCH_OFFICER | JSON `{ filename: "*.csv", csv: "<text>" }`; returns `{ batch, rows }` |
| GET | `/intake/batches` | LOAN_OFFICER, BRANCH_OFFICER | latest 50 batches |
| GET | `/intake/batches/:id` | LOAN_OFFICER, BRANCH_OFFICER | batch + rows (with `applicationReference`) |
| POST | `/applications/:id/consent` | LOAN_OFFICER, BRANCH_OFFICER | DRAFT only, once; logs `CONSENT_RECORDED` |

CSV columns (header required, any order/case, `-`/space → `_`): `full_name, date_of_birth (YYYY-MM-DD), amount (pesos, ≤2 decimals, optional thousands commas or ₱), tenor_months, purpose`.

## Assumptions
- The file carries no product column; every intake row applies for `PL-STD`.
- The CSV is sent as JSON text rather than multipart (no upload middleware needed). Cap: **64 KB and 200 rows**. 64 KB rather than 256 KB keeps the request under Express's default 100 KB JSON limit, so the shared bootstrap was not changed.
- Both front-line roles share one intake desk, so both see every batch.
- Name matching is exact after trimming, collapsing spaces and ignoring case; two applicants with the same name + DOB are treated as no match (INVALID).
- A file-level problem (missing column, no data rows, too many rows, unclosed quote, too large, not `.csv`) rejects the whole upload with 400 and stores nothing. Row-level problems never fail the upload.
- Amount conversion uses string/BigInt math only (no floats).

## Limitations
- No real email inbox: "email intake" means staff save the attachment and upload it.
- Rows are processed in one transaction; a 200-row file is fast enough for the MVP but isn't streamed.
- `raw` stores the parsed fields re-joined with commas, not the exact original line (quotes are lost).
- No simulator switch: intake calls no external service.

## Shared files touched
- `apps/api/src/applications/applications.service.ts` — `create` now delegates to a new `insertDraft` (used by intake, consent optional); new `recordConsent`; `submit` returns 409 without consent; `validateAgainstProduct` split out a `productLimitErrors` that returns the messages.
- `apps/api/src/applications/applications.controller.ts` — `POST :id/consent`.
- `apps/web/components/action-panel.tsx` — consent action + Submit gated on consent.
- `apps/web/app/applications/[id]/page.tsx` — channel label for INTAKE.

## Tests
- `apps/api/src/intake/parse.spec.ts` (unit): exact centavos conversion, bad amounts, bad/future dates, CSV quoting, header check, per-row field errors.
- `apps/api/src/intake/intake.int.spec.ts` (integration): batch → INTAKE drafts without consent + duplicate + out-of-limit + unknown customer + bad fields, batch list/detail; consent required before submit (409), consent by the wrong role (403), consent twice / after submit (409); withdrawn application is not a duplicate; file caps (missing columns, no rows, 201 rows, >64 KB, non-.csv); role 403s / 404 / 401.
- Totals: API 181 (170 existing + 11 new), web 18.
