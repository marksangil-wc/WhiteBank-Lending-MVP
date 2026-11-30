# F7 — Collections (track notes for the final docs pass)

PRD flow F7: Teresa Villanueva, 34 days past due → reminders → collector call and promise to pay → restructuring → if needed, write-off.

## Built
- **C1: simulated servicing feed.** `ServicingPort` and `RemindersPort` live in `packages/contracts/src/collections.ts`, behind the `servicing` and `reminders` switches. `SimulatedServicingAdapter` loads a booked loan's schedule from the simulated core on first use. Each instalment is settled by auto-debit on its due date unless it is marked missed. Payments go to missed instalments, oldest first and interest first. The adapter also rebooks restructures, idempotent by key, under an advisory lock.
- **Delinquency job.** `POST /collections/run-delinquency` (loan operations or collector), or `CollectionsService.runDelinquency()`. It works out days past due (DPD) from the oldest missed instalment and buckets them 1–30, 31–60, 61–90 or 90+ (91 days or more). It opens, updates, cures or reopens one `collection_cases` row per loan. It reads every snapshot before writing anything, so an outage changes nothing.
- **C2: queue and actions.** Seeded collectors are Jun Ramos (`collector@whitebank.test`) and Mia Torres (`collector2@`). `collection_actions` holds CALL (with an outcome), PROMISE_TO_PAY (amount in centavos, date) and NOTE. Contact rules (CLX-006) are enforced server-side through the injectable `CollectionsClock`: calls only 08:00–20:00 Asia/Manila, and at most 3 calls per case per Manila day, race-safe under a case row lock. Reminders go by bucket strategy (`REMINDER_STRATEGY`): at most one per case, channel and day, logged as SENT or FAILED in `reminder_deliveries`, and a re-run retries the failures.
- **C3: restructuring.** A collector or loan officer proposes a new tenor (3–60 months) and optionally a lower rate (never higher) on the outstanding principal. An approver approves (the proposer can't approve; the amount must be within the approver's authority limit), which rebooks in the core under server key `rs-<proposalId>` plus a client `Idempotency-Key`. The old unpaid lines are closed and a new schedule is built from `amortize`. Lending checks that the closed lines' unpaid principal equals the new schedule's principal, to the centavo. If the core's outstanding principal no longer matches the proposal, the core refuses with `STALE_PROPOSAL`.
- **C4: write-off and recoveries.** A collector recommends a write-off (91+ DPD only); the amount is outstanding principal plus unpaid arrears interest. An approver approves it within authority (maker-checker). Recoveries are idempotent by key and can never exceed the written-off amount.
- **UI.** `/collections` is the queue (bucket, DPD, overdue, balance, next action, run buttons). `/collections/[id]` is the case page: schedule with paid, missed and closed lines, actions log, call / promise / note form with contact-rule errors, reminders log, restructure form with old vs new schedule, write-off panel, and case history. `/collections/servicing` holds the demo controls (as-of date, mark missed, record payment), for loan operations only.
- Every change is logged as an `ActivityEvent` on the loan's application (`COLLECTION_*` actions).

## Endpoints
| Method | Path | Roles |
|---|---|---|
| POST | /collections/run-delinquency, /collections/run-reminders | LOAN_OPERATIONS, COLLECTOR |
| GET | /collections/cases[?status=OPEN], /collections/cases/:id | COLLECTOR, LOAN_OFFICER, APPROVER, LOAN_OPERATIONS, COMPLIANCE |
| POST | /collections/cases/:id/actions | COLLECTOR |
| POST | /collections/cases/:id/restructure | COLLECTOR, LOAN_OFFICER |
| POST | /collections/cases/:id/restructure/:pid/approve (Idempotency-Key), …/reject | APPROVER |
| POST | /collections/cases/:id/write-off | COLLECTOR |
| POST | /collections/cases/:id/write-off/approve, …/reject | APPROVER |
| POST | /collections/cases/:id/write-off/recoveries (Idempotency-Key) | COLLECTOR, LOAN_OPERATIONS |
| GET/PUT/POST | /collections/demo/loans, loans/:acct, as-of, loans/:acct/missed, loans/:acct/payments | LOAN_OPERATIONS, DEMO_MODE only |

## Seed
- Teresa Villanueva (synthetic): ₱120,000 over 24 months at 24% p.a., first due 2026-06-27, account `SIM-LN-F7000001`, application `WB-F7TERESA` (DISBURSED). Instalments 5 and 6 are missed and the servicing as-of date is 2026-11-30, so after the job runs she is **34 DPD in the 31–60 bucket**.
- The seed also writes the history a real loan picks up on the way to DISBURSED: an auto-approve decision record on the simulated prime bureau profile (reproducible), a signed offer, a booking request (prepared by Oscar, confirmed by Olive) and the disbursement. Her offer, loan account and `/applications/:id/reconciliation` all load and pass. Each record is written only if missing, so re-running the seed on an older database adds her history without duplicates.
- The as-of date is only set if none exists, so a demo that moved it keeps its date.

## Assumptions
- Auto-debit settles every instalment that isn't marked missed. A line due on the as-of date is not yet late.
- Payments go to interest first. Demo payments can't exceed the arrears.
- A promise to pay is for at most the overdue amount, dated between today and 30 days from today (Manila).
- The daily cap counts CALL actions. Reminders are limited separately to one per channel per day, and only during contact hours.
- Write-off eligibility is 91+ DPD (the 90+ bucket).

## Limitations
- A restructure re-amortises the **outstanding principal only**. Unpaid arrears interest on closed lines is not capitalised; bank policy would decide that.
- A write-off and its recoveries are lending-side records only. The simulated core isn't told about charge-off and recoveries don't post to the servicing feed.
- The original `loan_accounts` and `schedule_lines` rows stay as booked. The current schedule comes from the servicing feed, shown as generations.
- There is no scheduler. The delinquency and reminders jobs run from the UI or API (or a cron in production).
- The contact cap is per case, not per borrower across several loans.

## Tests
- `src/collections/delinquency.spec.ts` (21 unit tests): bucket boundaries 0/1/30/31/60/61/90/91, DPD maths, interest-first allocation, Manila contact hours and day, restructure reconciliation (a 1-centavo difference is refused).
- `src/collections/collections.int.spec.ts` (13 integration tests): the full F7 path for Teresa; the job's bucket boundaries on a real booked loan, then cure; contact hours (07:59 / 08:00 / 20:00); a daily cap of 3 under 5 concurrent calls; promise-to-pay validation; reminder failure then retry; restructure role checks, maker-checker, authority, outage, timeout with lost reply, and a concurrent same-key replay (core applied once); write-off eligibility, maker-checker, authority and recoveries (replay, over-limit, future date); servicing outage (the job changes nothing, the case page shows the error); role 403s; Teresa's seeded history (offer, loan account, reconciliation all pass, decision reproduces), its backfill on an older database, and a missing decision reported as a failed reconciliation check instead of a 500.
- Full suite: 201 API tests pass (170 existing + 31 new).

## Shared files touched
- `packages/contracts/src/index.ts`: one line, `export * from './collections';`.
- Everything else is in F7-owned files: the registries (`entities/modules/collections.ts`, `db/seeds/collections.ts`, `collections/collections.module.ts`, `web/lib/modules/collections.ts`) and new files.
