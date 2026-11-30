# WhiteBank Lending MVP — Product and Technical Design Notes

One personal loan, from application to disbursement, built so the bank can trust its decisions: enforced roles,
reproducible decisions, exact money and no duplicate bookings. Repository: `marksangil-wc/WhiteBank-Lending-MVP`.
The submitted MVP is the **staff web app** (the challenge is web only). All external services, including identity
verification, are **simulated**; all data is synthetic. Dev environment: Render, Singapore (see section 3).

---

## 1. Problem and scope

**Problem.** WhiteBank wants a working slice before committing to the full Lending build (PRD v0.1). Its main
question is whether the platform can be trusted with real lending decisions, not how many features it has.

**Users.** Loan officer (capture, review referrals, recommend with a reason); approver (decide within authority,
escalate above it); loan operations (book and pay out exactly once, with a second person checking); compliance
(read-only, reviews automatic AML escalations); branch officer (assisted applications, payslip OCR, F3); collector
(F7); credit risk (policy threshold changes with second-user approval, shadow and kill switch, F8).

**Scope (in).** Seeded personal loan (₱20k–₱500k, 6–36 months, 24% p.a.); capture and validation; policy rules →
scorecard → bands with reason codes and a stored decision record; referral review, counter-offer and overrides;
authority limits and escalation; borrower consent; offer disclosure with a simulated e-signature bound to the
terms; pre-booking checklist; two-person booking into a simulated core with an exact schedule; idempotent
disbursement; case history; failure handling for bureau, AML, core and payments. All eight PRD flows run: F1, F2,
F3, F6 and F8 are the core slice; F4 (CSV file intake), F5 (secured home loan through committee) and F7
(collections and restructuring) are separate tracks — see `docs/tracks/` for their details and limits.

**Success criteria.** F1 and F2 run end to end in the UI; every role boundary, authority limit and maker-checker
rule holds when the UI is bypassed (tested against the API); any decision can be reproduced from its record; the
schedule sums exactly to principal + interest; repeated or concurrent booking never creates a second loan; a
provider outage never declines or double-books a loan.

**Explicit deferrals vs the PRD.**
- **Borrower channel and self-service (SS).** The challenge is web only. A Flutter customer app (`apps/mobile`) with
  its `/customer/*` API, wallet and eKYC was explored and stays in the repository, but it is **deferred**: not part
  of the submitted MVP, the evaluated slice or the demo video. Staff record the borrower's consent and a simulated
  provider signs the offer. The staff app's "Customer app" tag and identity card belong to that deferred channel.
- Reporting (RPT), notifications (NTF), a product configurator for product terms, multi-tenancy, real SSO/MFA,
  ML scoring (AIS), champion/challenger, staged disbursement, expiry (WF-012; withdrawal is implemented) and a
  separate KYC check (only sanctions screening).
- Simplifications per track are listed in `docs/tracks/`; F8 changes thresholds, not a model.

**Key assumptions** (where the brief is silent).
- A1 *Override* = a human going against an automated outcome; it needs a reason code. Recommending on a referred case is not an override.
- A2 Hard policy declines (sanctions match, age outside 21–65) are final (422); other declines can be overridden and always go to an approver.
- A3 Authority applies to the amount approved (counter-offer if any). Seeded limits: Ana ₱150k, Sam ₱500k.
- A4 Booking is two-person (prepare, confirm); disbursement needs one operations user because terms were checked at booking.
- A5 A provider outage at submit refers the case (`BUREAU_UNAVAILABLE` / `AML_UNAVAILABLE`), never declines it.
- A6 Booked terms come from the decision record (rate) and latest approval; no fees; first due date one month after prepare, due day capped at 28.
- A7 Email-and-password staff login (seeded users, demo password `pass123`), with demo-only sign-up and a superadmin role picker, is acceptable for the challenge; production reuses WhiteBank backoffice SSO.
- A8 The simulated e-signature is bound to a SHA-256 of the exact disclosure. A9 Review SLA is 24 hours, shown not enforced.

---

## 2. Representative journey: a referred loan (F2)

Joel Reyes, freelancer, ₱45,000/month, thin bureau file, asks for ₱200,000 over 36 months. Criteria are automated tests.

| Step | Actor | Acceptance criteria |
|---|---|---|
| 1 Create, submit | Loan officer (Lea) | Out-of-limit amount/tenor or missing field → 400 with a readable message; saved case survives refresh |
| 2 Decide | System (simulated sanctions + bureau) | REFERRED, score 612 (C), reasons `THIN_FILE`, `SCORE_IN_REFER_BAND`; 24 h SLA starts; decision record stores inputs + `ruleset-v1`/`scorecard-v1`; reproduce returns the same outcome |
| 2b Documents | Loan officer | Case in INFO_REQUESTED cannot be recommended; simulated analysis shows ₱46,000 verified vs ₱45,000 declared; outage keeps the request open |
| 3 Recommend | Loan officer | Counter-offer ₱120,000 / 36; outside product limits → 400; an approver cannot recommend (403) |
| 4 Approve | Approver (Ana, ₱150k) | Officer cannot approve (403); the preparer cannot decide their own recommendation; at ₱200k Ana gets `403 AUTHORITY_EXCEEDED` and can only escalate to Sam |
| 4b Offer | Loan officer | Disclosure ₱4,707.94/month with effective rate and totals; no booking until signed; e-sign outage leaves the case unchanged, retry signs once |
| 5 Prepare | Ops (Oscar) | Checklist must pass; only approved cases; approver/officer get 403 |
| 6 Confirm | Ops (Olive) | Oscar cannot confirm his own booking (403); principal ₱120,000; 36 lines summing exactly to principal + interest |
| 7 Disburse | Ops | Exactly one payout; a repeat returns the original; reconciliation passes; history lists every step with actor and time |

---

## 3. System view

```mermaid
flowchart LR
  subgraph Browser
    W[Next.js staff console<br/>queue · forms · case page]
  end
  subgraph API[NestJS API]
    G[AuthGuard + @Roles<br/>ValidationPipe]
    A[Applications]
    R[Review]
    B[Booking]
    WF[WorkflowService<br/>state machine + activity log]
    D[Decision engine<br/>pure, versioned]
    M[Money: amortization<br/>integer centavos]
  end
  subgraph Ports[packages/contracts ports]
    P1[BureauPort]
    P2[KycAmlPort]
    P3[CoreBankingPort]
    P4[DisbursementPort]
  end
  subgraph Sim[Simulated providers — swap for real adapters]
    S1[Bureau fixtures]
    S2[AML fixtures]
    S3[Core banking<br/>idempotent by key]
    S4[Payment rail<br/>idempotent by key]
    SC[SimulationControl<br/>ok / outage / timeout]
  end
  DB[(PostgreSQL<br/>cases · decisions · loans · history)]
  W -- REST + JWT --> G --> A & R & B
  A --> D & WF
  R --> WF
  B --> WF & M
  A --> P1 & P2
  B --> P3 & P4
  P1 --> S1
  P2 --> S2
  P3 --> S3
  P4 --> S4
  SC -.-> S1 & S2 & S3 & S4
  A & R & B & WF --> DB
  S3 -. own tables .-> DB
```


The decision engine and money code are pure functions, unit-tested directly. Each provider sits behind a port in
`packages/contracts`; swapping a simulator for a real adapter changes one Nest binding. Simulators keep their own
tables (`sim_core_loans`, `sim_disbursements`) that Lending never reads. eKYC (deferred channel) is also simulated:
a Tencent adapter exists but `EKYC_PROVIDER` defaults to `simulated` and no keys are configured on the deployed
environment; it was exercised against a Tencent sandbox during exploration, and the submitted build makes no real
provider calls.

**Deployment.** The challenge dev environment is Render (Singapore): API https://whitebank-lending-mvp.onrender.com,
web https://whitebank-web.onrender.com, managed PostgreSQL, deployed from GitHub `main`. Setup: `README.md`.

---

## 4. Application lifecycle and data model

```mermaid
stateDiagram-v2
  [*] --> DRAFT: officer creates
  DRAFT --> SUBMITTED: officer submits
  SUBMITTED --> AUTO_APPROVED: system (band ≥ 700, no triggers)
  SUBMITTED --> REFERRED: system (600–699, thin file, above auto limit, provider outage)
  SUBMITTED --> AUTO_DECLINED: system (knockout or < 600)
  REFERRED --> INFO_REQUESTED: officer requests documents
  INFO_REQUESTED --> REFERRED: documents received and analysed
  REFERRED --> RECOMMENDED: officer
  AUTO_DECLINED --> RECOMMENDED: officer override (reason required, not for sanctions/age)
  RECOMMENDED --> APPROVED: approver within authority
  RECOMMENDED --> DECLINED: approver
  RECOMMENDED --> ESCALATED: approver above authority
  ESCALATED --> APPROVED: higher approver
  ESCALATED --> DECLINED: higher approver
  RECOMMENDED --> COMMITTEE_REVIEW: above every approver's limit (F5)
  ESCALATED --> COMMITTEE_REVIEW: above every approver's limit (F5)
  COMMITTEE_REVIEW --> APPROVED: quorum, majority approve
  COMMITTEE_REVIEW --> DECLINED: quorum, majority decline or tie
  AUTO_APPROVED --> OFFER_ACCEPTED: officer sends offer, borrower e-signs (simulated)
  APPROVED --> OFFER_ACCEPTED: officer sends offer, borrower e-signs (simulated)
  OFFER_ACCEPTED --> BOOKING_PENDING: ops prepares (checklist must pass)
  BOOKING_PENDING --> BOOKED: second ops user confirms (core books)
  BOOKED --> DISBURSED: ops disburses
```


Every arrow is one row in `TRANSITIONS` (`state-machine.ts`) naming the roles allowed to take it. All status
changes go through `WorkflowService.transition()`, which rejects anything else (403 wrong role, 409 wrong state)
and writes an `ActivityEvent` (actor, from, to, time, payload) in the same transaction.

**How the key records are created.** On submit, an immutable `decision_records` row stores the inputs (bureau/AML
snapshot, as-of date), ruleset and scorecard versions, rule results, score, outcome and reason codes. Review writes
`recommendations` and `approvals` (preparer, decider, override code, approved terms); offer acceptance writes
`offers` (signed terms, disclosure, document hash). Prepare writes one `booking_requests` row per case (terms, first
due date, payout account, preparer). Confirm creates `loan_accounts` + `schedule_lines`, unique on `applicationId`
and `bookingIdempotencyKey`, with the schedule copied from the core. Disburse writes `disbursements`, unique on
`loanAccountId` and `idempotencyKey`. `activity_events` is the case history.

---

## 5. Security boundaries

| Control | Where it is enforced |
|---|---|
| Signed-in user | Email + password login (salted scrypt, rate-limited); global `AuthGuard`: HS256 JWT, required 32+ char secret; token carries only the user id, role re-read from the DB each request; superadmin tokens are refused by every lending route |
| Role per action | `@Roles(...)` on each route **and** the role list on each state transition |
| Case visibility | `ApplicationsService.getVisible`: status set per role; out-of-role cases return 404 |
| Maker-checker | `assertMakerChecker` in `ReviewService.decide`; `BookingService.confirm` refuses the preparer; rule changes need drafter, approver and a third user to go live (`RulesetsService`) |
| Authority limits | `assertWithinAuthority` reads the limit from the DB (at-limit passes, +1 centavo fails); escalated cases only decided by an approver whose limit covers them |
| Overrides | `review-rules.ts`: reason required; sanctions/age declines never end in approval, checked at recommendation and at decision |
| Input and concurrency | `ValidationPipe` (whitelist, forbid unknown); limits re-checked server-side; `SELECT … FOR UPDATE` + status re-check + unique constraints |
| Compliance | read-only role; only it lists/reviews escalations |
| Tracks (F4, F5, F7) | officer-only intake with caps; one committee vote per member; contact rules and restructure/write-off maker-checker under a case lock (see `docs/tracks/`) |
| Demo-only features | sign-up, the superadmin role picker (needs a superadmin session) and `PUT /simulation` exist only while `DEMO_MODE` is not `false`; staff log in with hashed passwords; helmet, rate limits, Swagger off in production |

The customer `/customer/*` routes and their `CustomerGuard` belong to the **deferred** customer app and are not part
of the evaluated slice. The UI hides actions a role cannot take, but every rule holds against the raw API
(integration tests per control, e.g. `review.int.spec.ts`, `booking.int.spec.ts`, `security.int.spec.ts`).

---

## 6. Three technical decisions

**D1. Money as integer centavos (`bigint`), not `numeric` or JS numbers.**
*Alternatives:* PostgreSQL `numeric(18,2)` with a decimal library end to end; JS `number`.
*Why:* integers cannot drift; sums and equality checks are exact, so "schedule total = principal + interest"
is a simple equality. `decimal.js` (40 digits) is used only inside the instalment formula, then rounded half-up.
JSON carries strings so no client turns them into floats. *Trade-off:* formatting and parsing everywhere (`pesosToCentavos` rejects more than 2 decimals); rates
must be whole basis points. *Risk:* a future product with sub-centavo rates or daily accrual. *Reconsider if*
the core's API uses a decimal type, in which case store `numeric` and keep the same rounding rule.
**Rounding rule:** instalment = P·r / (1 − (1+r)^−n) rounded half-up; each month's interest = balance·r rounded
half-up; principal = instalment − interest; the last month takes the remaining balance. Example: ₱150,000 at
24% over 24 months → ₱7,930.66 (exact 7,930.6646…).

**D2. Duplicate protection = client idempotency key + idempotent providers + DB uniqueness + row lock.**
*Alternatives:* status check only ("if BOOKED, refuse"); a distributed lock; an outbox with a background worker.
*Why:* a status check alone fails on a lost response (the core booked, we didn't record it, the retry books
again). Each layer covers a different failure: the **client key** turns a repeated API request into a replay,
and a key already used on another case gets `409 IDEMPOTENCY_KEY_REUSED`; the **provider key is server-side and
fixed per case** (booking request id for the core, loan account id for payments), so any retry — by any user,
with any client key — reaches the same core loan or payment after a timeout; the **row lock** with a
status re-check serialises concurrent requests; **unique constraints** are the last line if code is wrong.
Concurrent losers get the winner's result (same key) or `409 ALREADY_BOOKED`. *Trade-off:* clients must keep their key until success (the UI stores one per case and action) to get a replay. *Limitation:* holds within one database and assumes the real core honours idempotency keys. *Reconsider* for high volume or multiple services: an outbox and a booking
worker that owns retries.

**D3. Deterministic rules → points scorecard → bands, versioned, instead of an ML model.**
*Alternatives:* an ML model (logistic regression or gradient boosting) behind the same interface; an external
decision engine (PRD DEC-007).
*Why:* the brief values consistent, explainable and reproducible decisions over predictive power, and there is
no outcome data to train on (PRD AIS-003 cold start). The engine is a pure function `decide(inputs)`; policy
knockouts run first; the record stores the exact inputs (bureau snapshot, as-of date, kill-switch flag, ruleset
thresholds) and versions, so `reproduce` re-runs it and compares. A provider outage is an input
(`{unavailable}`), so it is reproducible too. Thresholds are a versioned `rulesets` row (draft → test harness →
second-user approval → shadow → live); each application is pinned to the version live at creation. *Trade-off:* a crude scorecard (bureau score ±
tenure, DTI and file depth); scorecard *points* are still code (`scorecard-v2`), only thresholds are configurable.
*Risk:* a scorecard code change makes old decisions unreproducible — `reproduce` reports that instead of guessing.
*Reconsider* once there are outcomes: plug a model in behind the same function, in shadow mode first (PRD AIS-006).

---

---

## 7. Limitations and next steps

**Known limitations**
- Staff log in with a password but no MFA, and every seeded user shares the published demo password `pass123`; demo-mode
  sign-up and the superadmin picker make a demo deployment effectively public (synthetic data only). Simulation switches
  are in memory and shared. Sign-up, the superadmin and the switches disappear with `DEMO_MODE=false`.
- The token sits in browser storage (XSS exposure); production should use an httpOnly SameSite cookie, CSRF protection and a CSP. Tokens last 8 hours with no revocation beyond the per-request role check.
- Provider calls run outside the DB transaction: two simultaneous submits may screen twice (one decision stored).
- Product terms and authority limits live in seed data; the kill switch has no second approver, by design.
- Simulators are deterministic fixtures; real providers will be slower, flakier and messier.
- Single tenant, no field-level encryption; large overrides need no second approver; no case assignment (WF-002).
- The borrower channel (customer app, wallet, eKYC) is deferred; borrower actions are recorded by staff.

**Next steps**
1. Real SSO/MFA via the WhiteBank backoffice module; simulation controls restricted to non-production.
2. Configuration of product terms and authority limits with versions and maker-checker (PRD P1).
3. Booking outbox + worker that owns core retries and alerts on stuck `BOOKING_PENDING` cases.
4. Borrower notifications, then the web-first borrower channel if WhiteBank wants self-service.
5. Contract tests running every simulator and real adapter against one conformance suite (PRD IH-009).

**How to verify.** `pnpm test`: 292 API tests (unit + integration on a real embedded PostgreSQL) and 22 web tests.
F1 per the PRD: Maria, ₱150,000 / 24 → 742 (A), auto-approved → ₱7,930.66/month signed → booked by two operations
users → disbursed; `GET /applications/:id/reconciliation` passes. Demo script: `README.md`.
