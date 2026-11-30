# F5 — Secured home loan through credit committee (track notes)

Journey: Carlo Mendoza (synthetic) borrows ₱4,500,000 over 240 months at 7.5% p.a. to buy a condo unit
appraised at ₱5,600,000. LTV 80.4% is above the 80% cap, so the case is referred; ₱4.5M is above every
approver's authority, so a three-member credit committee decides it; booking needs lien and insurance, and
the payout goes to the developer.

## Built
- **B1 Secured product and collateral.** `loan_products.secured` (default false). Seed `HL-STD` Home Loan
  (₱500k–₱10M, 60–300 months, 7.50%, auto-approve limit 0, secured), applicant Carlo Mendoza (₱180k/mo,
  `prime` bureau profile), third approver Paolo Committee Approver (₱500k). `collateral` table (one per case:
  type `CONDO_UNIT`, title no., address, developer payee name/account, appraised value/at/reference, lien and
  insurance flags + references). `AppraisalPort` in `packages/contracts` with `SimulatedAppraisalAdapter`
  (`appraisal` switch: outage/timeout → 503 `APPRAISAL_UNAVAILABLE`, nothing stored, logged `APPRAISAL_FAILED`).
  Title `CCT-SIM-0451` appraises at ₱5.6M; others ₱3M.
- **B2 LTV rule.** `RulesetParams.ltvCapBps?` (RULESET_V1 = 8000). Engine rule `LTV` runs only for
  `secured` inputs and a ruleset that has a cap: amount ÷ appraised value > cap → REFER `LTV_ABOVE_CAP`
  (detail rounds up to 0.1%, e.g. "LTV 80.4% of appraised value"; exactly 80.0% passes). Inputs gain
  `secured` and `appraisedValueCentavos` only for secured products, so personal-loan inputs are byte-identical.
  Submit of a secured case without an appraisal → 409 `APPRAISAL_REQUIRED`. Ruleset drafts accept an optional
  `ltvCapBps` (1000–10000); the rulesets page shows the field.
- **B3 Credit committee.** Transitions `RECOMMENDED|ESCALATED → COMMITTEE_REVIEW → APPROVED|DECLINED`
  (APPROVER). `committee_reviews` (quorum 3, status, amount/tenor, combined conditions, minutes) and
  `committee_votes` (unique review+member). Refer only when the amount to approve is above every approver's
  limit (else 409), the recommendation isn't DECLINE, no hard decline, and ≥3 eligible approvers. Vote: one per
  member (409 `ALREADY_VOTED`, DB unique backstop), the recommender can't vote (403), the case row is locked
  for the whole vote so concurrent final votes produce exactly one outcome. At quorum: majority APPROVE →
  APPROVED (tie declines), conditions = approving members' conditions; minutes text generated; an `Approval`
  row carries the committee terms so offer/booking work unchanged. Existing single-approver flow untouched.
- **B4 Security and payout.** Loan operations records lien and insurance (`OFFER_ACCEPTED` only, logged
  `LIEN_REGISTERED` / `INSURANCE_RECORDED`). Pre-booking checklist adds: collateral appraised, lien registered,
  insurance in place, developer payee named. `prepare` books the payout to the developer account; reconciliation
  adds "Payout went to the developer named on the offer".
- **UI.** Product picker on New application; case page "Collateral and appraisal" card (register form,
  order/re-order appraisal, LTV vs cap, lien/insurance forms for ops, payout payee); "Credit committee" card
  (refer button for approvers above their authority, votes, quorum progress, vote form with conditions,
  conditions of approval, minutes); COMMITTEE_REVIEW stage/banner; `appraisal` simulator switch.

## Endpoints (all under `/applications/:id`)
| Method | Path | Role | Notes |
|---|---|---|---|
| GET | `collateral` | any who can see the case | `{ secured, collateral, ltvBps }` |
| POST | `collateral` | LOAN_OFFICER | DRAFT/REFERRED; secured products only; once |
| POST | `collateral/appraisal` | LOAN_OFFICER | DRAFT/REFERRED; 503 on provider outage |
| POST | `collateral/lien` | LOAN_OPERATIONS | `{ reference }`, OFFER_ACCEPTED |
| POST | `collateral/insurance` | LOAN_OPERATIONS | `{ reference }`, OFFER_ACCEPTED |
| GET | `committee` | any who can see the case | `{ review, votes, quorum }` |
| POST | `committee/refer` | APPROVER | RECOMMENDED/ESCALATED |
| POST | `committee/vote` | APPROVER | `{ vote: APPROVE|DECLINE, conditions? }` |

## Shared files touched (each a small, additive change)
- `packages/contracts/src/index.ts` — AppraisalPort + `APPRAISAL_PORT` appended.
- `apps/api/src/entities/index.ts` — `LoanProduct.secured` column.
- `apps/api/src/decision/decision-engine.ts` — `ltvCapBps?`, `secured`/`appraisedValueCentavos` inputs, `LTV_ABOVE_CAP`, `ltvRule`.
- `apps/api/src/applications/applications.service.ts` — submit: appraisal guard + secured inputs.
- `apps/api/src/booking/booking.service.ts` — secured checklist items, developer payout account, payee reconciliation check (via `home-loan/secured.ts`, no-ops for unsecured).
- `apps/api/src/db/seed.ts` — the "max amount must be approvable by someone" check skips secured products (committee covers them).
- `apps/api/src/rulesets/rulesets.controller.ts`, `rulesets.service.ts` — optional `ltvCapBps`.
- `apps/web/app/applications/[id]/page.tsx` — mounts `HomeLoanCards` for secured products, COMMITTEE_REVIEW stage/banner, booking panel remounts when activity changes (so the checklist refreshes after lien/insurance).
- `apps/web/app/applications/new/page.tsx` — product picker (shown when there is more than one product).
- `apps/web/app/rulesets/page.tsx`, `apps/web/lib/types.ts` — LTV cap field; `Product.secured`.
- Migration `1796021724297-HomeLoan.ts`.

## Assumptions
- One collateral per application; type `CONDO_UNIT` only. The developer payee is captured with the collateral
  and shown with the offer on the case page; the offer record itself is unchanged.
- Committee members are all users with role APPROVER (seeded three: Ana, Sam, Paolo); quorum 3, simple majority
  of votes cast at quorum, tie declines. The approver who refers may vote. The final voter is recorded as
  `decidedBy` on the Approval; the full vote list is in the review, minutes and activity log.
- A DECLINE recommendation is decided by a single approver (declining needs no authority), so it can't be
  referred to committee.
- Lien registration and insurance are simulated registry flags recorded by operations (no provider port/switch).
- LTV uses the amount being decided at submit (requested amount); a counter-offer is not re-run through LTV.
- An existing database whose LIVE ruleset predates `ltvCapBps` runs no LTV rule until credit risk publishes a
  ruleset with the cap (fresh seeds get 8000 from RULESET_V1).

## Limitations / not done
- Re-appraisal on a referred case updates the collateral but does not re-run the decision.
- No committee timeout/expiry, no vote change or abstain, no per-member conditions approval step.
- The booking panel's "Disbursed" line shows amount and reference; the payee appears on the collateral card and
  in reconciliation.

## Tests
- `decision/ltv.spec.ts` (6): 80.4% refers, 80.0% passes, +1 centavo refers, missing `ltvCapBps` = old
  behaviour, unsecured unaffected, missing appraisal refers.
- `home-loan/committee-rules.spec.ts` (4): quorum, majority/decline/tie, conditions, minutes.
- `home-loan/home-loan.int.spec.ts` (14): collateral + appraisal (₱5.6M, LTV 8036 bps), appraisal outage +
  retry, invalid/duplicate/unsecured/role 403s, submit without appraisal 409, LTV_ABOVE_CAP with inputs and
  reproduce, single approver 403 → committee, within-authority can't go to committee, majority approve with
  conditions/minutes + double vote 409, majority decline, non-approver 403 / invalid vote 400 / recommender
  403, concurrent final votes → one outcome, checklist blocks without lien/insurance, ops-only registry
  actions, full F5 path to developer payout with reconciliation and activity log.
- `pnpm test`: API 21 suites, 194 tests (170 existing + 24 new), all green; web typecheck and tests green.
- Browser walk (ports 3102/4102): Carlo created with the Home Loan product, collateral registered, appraisal
  ₱5.6M / LTV 80.4%, submitted → REFERRED (LTV_ABOVE_CAP), recommended, referred to committee by Ana, Ana voted
  in the UI with a condition, Sam and Paolo approved → APPROVED with conditions and minutes, offer signed, ops
  recorded lien and insurance in the UI, checklist all passed, booked by two ops users, paid to
  SIM-DEV-SKYLINE-001, reconciliation all passed.
