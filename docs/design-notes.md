# Design notes (working draft)

Running list of decisions and assumptions. It becomes the 4–6 page Product and Technical Design Notes.

## Assumptions
- **A1. Override definition.** An override is a human going against the automated outcome:
  recommending APPROVE or COUNTER_OFFER on an AUTO_DECLINED case, or an approver approving against a
  DECLINE recommendation. Both need an override reason code (and a note for `OTHER`). A REFERRED case has
  no automated answer, so any recommendation on it is not an override.
- **A2. Hard policy declines are final.** Sanctions matches and age outside 21–65 cannot be overridden
  (returns 422). Other declines (DTI, default, low score) can be, with a reason, and always go to an approver.
- **A3. Authority limits.** The limit applies to the amount being approved: the counter-offer amount
  if there is one, otherwise the requested amount. Declining needs no limit. An approver above their limit
  gets `403 AUTHORITY_EXCEEDED` and may escalate; only an approver whose limit covers the amount can approve
  an escalated case. Seeded limits: Ana ₱150,000, Sam ₱500,000.
- **A4. Maker-checker for approvals.** The user who prepared the recommendation cannot decide it.
  The role split already prevents this; the backend also checks user ids in case roles change.
- **A5. Bureau or AML outage** sends the case to manual review (REFERRED, reason `BUREAU_UNAVAILABLE` /
  `AML_UNAVAILABLE`), never an automatic decline. A hard policy knockout still declines.
- **A6. Two-person booking.** One operations user prepares the booking (fixes the approved terms, first
  due date and payout account); a different operations user confirms it, which books in the core.
  Disbursement needs one operations user, because the amount and payout account were fixed and checked at booking.
- **A7. Booked terms.** An auto-approved loan books the requested amount and tenor. A referred loan books the
  terms on its latest approval (the counter-offer if there was one). No fees; disbursed amount = principal.
- **A8. Repayment dates.** First due date is one month after the prepare date; due days are capped at 28.

## Where each rule is enforced
| Rule | Enforced in | Tested in |
|---|---|---|
| Role per endpoint | `AuthGuard` + `@Roles` | `auth.guard.spec.ts`, `*.int.spec.ts` |
| Case visibility by role (404) | `ApplicationsService.getVisible` | `applications.int.spec.ts` |
| Allowed status changes | `state-machine.ts` → `WorkflowService.transition` | all integration suites |
| Override reasons, hard declines | `review-rules.ts` | `review-rules.spec.ts`, `review.int.spec.ts` |
| Authority limit, escalation | `review-rules.ts`, `ReviewService` | same |
| Maker-checker (approval) | `review-rules.ts` | `review-rules.spec.ts` |
| One decision / one approval per case | row lock (`SELECT … FOR UPDATE`) + status re-check | concurrent tests in both suites |
| Two-person booking | `BookingService.confirm` | `booking.int.spec.ts` |
| One loan account / one payout | idempotency key + unique constraints + row lock | `booking.int.spec.ts` |
| Schedule reconciles | `amortization.ts`, `assertScheduleReconciles` | `amortization.spec.ts`, `schedule-check.spec.ts` |

## Money
Integer centavos in `bigint` columns, strings in JSON; `decimal.js` (40 digits) for intermediate math.
- Monthly rate r = annual rate (bps) / 10000 / 12, unrounded.
- Instalment = P·r / (1 − (1+r)^−n), rounded half-up to the centavo.
- Each month: interest = balance·r rounded half-up; principal = instalment − interest.
- Final month: principal = remaining balance, so it absorbs all rounding.
- Result: Σ principal = P exactly and Σ total = P + Σ interest exactly. The core computes the schedule
  (PRD P2); Lending re-checks it reconciles before recording the booking (502 if not).
- Example: ₱150,000 at 24% p.a. over 24 months → instalment ₱7,930.66 (exact value 7,930.6646).

## Duplicate protection (booking and disbursement)
1. The client sends an `Idempotency-Key` header (required) on confirm and disburse; the UI creates one key
   per attempt and reuses it on retry.
2. If a loan account already exists for the case: same key → return the stored result (`replayed: true`);
   different key → `409 ALREADY_BOOKED`. Same for disbursements (`409 ALREADY_DISBURSED`).
3. The simulated core and payment rail are idempotent by key, so a retry after a lost response
   (simulated `timeout`) gets the same core loan / payment instead of a second one.
4. The write runs under a row lock with a status re-check, and the database enforces uniqueness on
   `loan_accounts.applicationId`, `loan_accounts.bookingIdempotencyKey`, `disbursements.loanAccountId` and
   `disbursements.idempotencyKey`. A concurrent loser gets the winner's result (same key) or 409.
5. `GET /applications/:id/reconciliation` checks that status, decision, approval, loan account, schedule and
   disbursement agree.

## Failure handling
| Failure | Result |
|---|---|
| Bureau / AML outage at submit | Case REFERRED with `BUREAU_UNAVAILABLE` / `AML_UNAVAILABLE` |
| Core outage at confirm | 503 `CORE_UNAVAILABLE`, nothing booked, case stays BOOKING_PENDING, `BOOKING_FAILED` logged; retry books it |
| Core timeout (booked, response lost) | 503; retry with the same key records the same core loan |
| Payment timeout | 503 `DISBURSEMENT_UNAVAILABLE`; retry with the same key pays out once |
Failures are toggled per provider at `PUT /simulation` (`ok` / `outage` / `timeout`).

## Concurrency limitation
Row locks serialise actions on one case within one PostgreSQL database. Provider calls happen outside the
lock, so a case may be screened twice if submitted twice at once; only one decision is stored. Idempotency
holds as long as the client reuses its key; a client that sends a new key on every retry is refused once the
first attempt has been recorded, but a new key sent while the core is still unreachable relies on the core's
one-loan-per-application rule.
