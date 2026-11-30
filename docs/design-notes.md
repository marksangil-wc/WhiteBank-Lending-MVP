# WhiteBank Lending MVP — Product and Technical Design Notes

One personal loan, from application to disbursement, built so the bank can trust its decisions:
enforced roles, reproducible decisions, exact money and no duplicate bookings.
Repository: `marksangil-wc/WhiteBank-Lending-MVP`. All external services are **simulated** and all data is synthetic.

---

## 1. Problem and scope

**Problem.** WhiteBank wants a working slice before committing to the full Lending build (PRD v0.1). Its
main question is whether the platform can be trusted with real lending decisions, not how many features it has.

**Users in this release.**

| Role | Needs |
|---|---|
| Loan officer | Capture an application without losing it; review referred cases; recommend with a reason |
| Approver | Decide within their authority, escalate above it |
| Loan operations | Book and pay out exactly once, with a second person checking |
| Compliance (read-only role) | Sees every case; reviews AML escalations raised automatically on sanctions hits |
| Branch officer | Capture assisted applications, scan the payslip, confirm verified income (PRD F3) |
| Collector (F7) | Work delinquent loans: calls and promises within contact rules, propose restructures and write-offs |
| Credit risk (two users) | Change policy thresholds safely: draft, test, second-user approval, shadow, live, kill switch (PRD F8) |

**Scope (in).** Seeded personal loan product (₱20k–₱500k, 6–36 months, 24% p.a.); application capture and
validation; policy rules → scorecard → bands with reason codes and a stored decision record; referral review,
counter-offer and overrides; authority limits and escalation; two-person booking into a simulated core with an
exact schedule; idempotent disbursement; case history; borrower consent; offer disclosure (monthly payment,
effective rate, total interest, total payable) with a simulated e-signature bound to the terms; a pre-booking checklist; failure handling for bureau, AML, core and payments.

**Success criteria.** F1 and F2 run end to end in the UI; every role boundary, authority limit and maker-checker
rule holds when the UI is bypassed (tested against the API); any decision can be reproduced from its record;
the schedule sums exactly to principal + interest; repeated or concurrent booking never creates a second
loan; a provider outage never declines or double-books a loan.

**Deferred from the PRD (explicitly).** Borrower app and self-service (SS) — the borrower's consent and e-signature are
recorded by staff and a simulated provider instead,
documents and OCR (DOC, INT-008), collateral and secured loans (COL), collections (CLX), reporting (RPT),
notifications (NTF), product configurator UI and versioned maker-checker config (PC, P1), multi-tenancy,
real SSO/MFA, AI/ML scoring beyond a points scorecard (AIS), champion/challenger, staged disbursement,
expiry (WF-012; withdrawal is implemented), a separate KYC check (only sanctions screening).
All eight PRD flows (F1–F8) are implemented. F1, F2, F3, F6 and F8 are the core slice; F4 (file intake), F5 (secured
home loan through credit committee) and F7 (collections and restructuring) were added afterwards as separate tracks —
see `docs/tracks/` for their details, assumptions and limitations. Simplifications: F3 has no pre-fill from core
(applicants are seeded core customers); F4 takes a CSV upload, not a live mailbox; F5 supports one condo collateral
and a three-approver committee; F7 runs on a simulated servicing feed with demo controls and on-demand jobs (no
scheduler); F8 changes policy thresholds, not an ML model.

**Assumptions** (where the brief is silent):

| # | Assumption |
|---|---|
| A1 | An **override** is a human going against an automated outcome: recommending approve or counter-offer on an auto-declined case, or an approver approving against a decline recommendation. Both need a reason code (and a note for `OTHER`). A referred case has no automated answer, so recommending on it is not an override. |
| A2 | **Hard policy declines are final**: a sanctions match or age outside 21–65 cannot be overridden (422). Other declines (DTI, default, score) can be, with a reason, and always go to an approver. |
| A3 | **Authority** applies to the amount being approved: the counter-offer if any, else the requested amount. Declining needs no limit. Seeded limits: Ana ₱150k, Sam ₱500k. |
| A4 | **Two-person booking**: one operations user prepares (fixes terms, first due date, payout account), another confirms. Disbursement needs one operations user because amount and account were fixed and checked at booking. |
| A5 | **A provider outage at submit refers the case** (`BUREAU_UNAVAILABLE` / `AML_UNAVAILABLE`); it never auto-declines. |
| A6 | **Booked terms**: auto-approved → requested amount and tenor; referred → latest approval's terms; the rate is the one the decision used (from the decision record), not today's product rate. No fees; disbursed amount = principal. First due date one month after prepare; due day capped at 28. |
| A7 | **Demo sign-in** (pick a seeded user, no password) is acceptable for a challenge MVP; the PRD reuses WhiteBank backoffice SSO in production. |
| A8 | **Borrower actions by staff**: with no borrower app in scope, the officer records consent at capture and sends the offer; the simulated e-signature provider signs on the borrower's behalf. The signature is bound to a SHA-256 of the exact disclosure. |
| A9 | **Review SLA** is 24 hours from referral (the PRD's "1 business day" without a holiday calendar); it keeps running while documents are awaited. Breaches are shown, not enforced. |
| A10 | **Assisted applications**: the income-mismatch rule compares *declared* income with what OCR read from the payslip, never with a typed figure. Staff confirm a verified figure (used for DTI) that may correct the OCR downwards but never exceed it; a re-scan clears it. |

---

## 2. Representative journey: a referred loan (F2)

Joel Reyes, freelancer, ₱45,000/month income, thin bureau file (1 tradeline), asks for ₱200,000 over 36 months.

| Step | Actor | What happens | Acceptance criteria (each is an automated test) |
|---|---|---|---|
| 1 | Loan officer (Lea) | Creates and submits the application | Out-of-limit amount/tenor or a missing field → 400 with a readable message; saved case survives refresh |
| 2 | System | Sanctions screen + bureau pull (simulated), rules, scorecard | Outcome REFERRED; score 612 (grade C), as in the PRD; review SLA clock starts (24 h); reasons `THIN_FILE`, `SCORE_IN_REFER_BAND`; decision record stores inputs + `ruleset-v1`/`scorecard-v1`; reproduce returns the same outcome |
| 2b | Loan officer | Requests 3 months of bank statements; records the upload; simulated analysis verifies income | Case waits in INFO_REQUESTED and cannot be recommended; analysis shows verified ₱46,000 vs declared ₱45,000 (match); analysis outage keeps the request open |
| 3 | Loan officer | Recommends a counter-offer of ₱120,000 / 36 months with a note | Counter-offer outside product limits → 400; an approver cannot recommend (403) |
| 4 | Approver (Ana, ₱150k) | Approves the counter-offer | Officer cannot approve (403); the preparer cannot decide their own recommendation; at ₱200k Ana gets `403 AUTHORITY_EXCEEDED` and can only escalate to Sam |
| 4b | Loan officer | Sends the offer for e-signature | Disclosure shows ₱4,707.94/month, effective rate, totals; booking impossible until signed; e-sign outage leaves the case unchanged and a retry signs once |
| 5 | Ops (Oscar) | Prepares the booking (pre-booking checklist must pass) | Only approved cases; approver/officer get 403 |
| 6 | Ops (Olive) | Confirms → loan booked in the simulated core | Oscar cannot confirm his own booking (403); loan principal ₱120,000 (approved, not requested); 36 schedule lines summing exactly to principal + interest |
| 7 | Ops | Disburses | Exactly one payout; a repeat returns the original; reconciliation shows all checks passing; history lists every step with actor and time |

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

The decision engine and money code are pure functions with no I/O, so they are unit-tested directly.
Each provider sits behind an interface in `packages/contracts`; workflow and decision code import only the
interface, so replacing a simulator with a real provider changes one Nest provider binding. The simulators
keep their own tables (`sim_core_loans`, `sim_disbursements`) that Lending never reads.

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
changes go through `WorkflowService.transition()`, which rejects anything else (403 wrong role, 409 wrong
state) and writes an `ActivityEvent` with actor, from, to, time and payload in the same transaction.

**Records created along the way.**

| Record | Created when | Key facts |
|---|---|---|
| `applications` | create | status, `version` column, amounts in centavos |
| `decision_records` | submit | immutable; inputs (incl. bureau/AML snapshot and as-of date), versions, rule results, score, outcome, reason codes |
| `recommendations` / `approvals` | review | preparer and decider, override code, approved terms |
| `applications.consent*` | create | consent version and time; creation is refused without it |
| `information_requests` | info requested / received | item, months, simulated statement analysis |
| `compliance_escalations` | sanctions decline | watchlist hit, status, Compliance review note and reviewer |
| `offers` | offer accepted | signed terms, disclosure (instalment, effective rate, totals), document hash, envelope id |
| `booking_requests` | prepare | approved terms, first due date, payout account, preparer (one per case) |
| `loan_accounts` + `schedule_lines` | confirm | unique on `applicationId` and `bookingIdempotencyKey`; schedule copied from the core |
| `disbursements` | disburse | unique on `loanAccountId` and `idempotencyKey` |
| `activity_events` | every change | the case history |

---

## 5. Security boundaries

| Control | Where it is enforced | Test |
|---|---|---|
| Signed-in user | Global `AuthGuard`: HS256 JWT with a required 32+ char secret (no fallback); the token carries only the user id and the role is re-read from the DB each request | `auth.guard.spec.ts`, `config.spec.ts`, `security.int.spec.ts` |
| Role per action | `@Roles(...)` on each route; plus the role list on each state transition | 403 tests: officer approve, approver recommend, ops recommend/approve, officer/approver create, approver submit, officer/approver book |
| Case visibility | `ApplicationsService.getVisible`: status set per role; out-of-role cases return **404** so their existence is not leaked. Loan officers share one team queue (as in the prototype) | `applications.int.spec.ts` |
| Maker-checker: approval | `assertMakerChecker(preparedBy, decider)` in `ReviewService.decide` | `review-rules.spec.ts` |
| Maker-checker: booking | `BookingService.confirm` refuses the preparer | `booking.int.spec.ts` |
| Authority limit | `assertWithinAuthority` reads the approver's limit from the DB, not the token | at-limit passes, +1 centavo fails; ₱200k blocked for Ana |
| Escalation | only above your own limit; only a covering approver can approve | `review.int.spec.ts` |
| Overrides | `review-rules.ts`: reason required; sanctions/age declines can never end in an approval, checked at recommendation **and** at the approver's decision | unit + integration (regression for the decline-recommendation path) |
| Input | `ValidationPipe` (whitelist, forbid unknown fields); centavos as digit strings; product limits re-checked server-side | 400 tests |
| Concurrency | `SELECT … FOR UPDATE` on the case row + status re-check + unique constraints | concurrent submit, approve, confirm tests |
| Escalated cases | only an approver whose limit covers the amount may decide (approve **or** decline) | `review.int.spec.ts` |
| Compliance | read-only role: sees all cases, no route lets it act on one; only it can list/review escalations; sanctions and age declines are read-only for lending staff | `compliance.int.spec.ts` |
| Rule changes | `RulesetsService`: only the drafter tests/submits/withdraws a draft; the drafter cannot approve or reject it once submitted; the shadow approver cannot also make it live (so going live takes three people); a partial unique index allows one LIVE and one SHADOW even under concurrent approvals; shadow and test harness compare thresholds with automation on; every change in `config_events` | `rulesets.int.spec.ts`, `validate-params.spec.ts` |
| Intake (F4) | officer roles only; 64 KB / 200-row cap; 10 uploads/min per client; duplicate rows name the other application only to viewers whose role may see it (decided when the batch is read); no payslip processing before consent; duplicate rule under an applicant row lock; intake drafts can't be submitted without recorded consent | `intake.int.spec.ts` |
| Committee (F5) | one vote per member (unique index), recommender can't vote, case locked per vote so concurrent final votes give one outcome; LTV cap in the versioned ruleset (inherited by drafts, backfilled on older databases) and enforced on counter-offers | `home-loan.int.spec.ts`, `ltv.spec.ts` |
| Collections (F7) | contact hours and daily cap enforced server-side under a case lock; restructure and write-off maker-checker within authority, mutually exclusive while pending, and a write-off re-checked against the core at approval (closed if the principal changed or it fell below 90+ DPD; amount refreshed if only arrears interest moved); case list paged (max 200) with allow-listed filters; rebook idempotent and reconciled to the centavo; demo servicing controls ops-only and demo-mode-only | `collections.int.spec.ts`, `delinquency.spec.ts` |
| Applicant data | `GET /applicants` loan officers only, picker fields only | `security.int.spec.ts` |
| Abuse and exposure | helmet headers; rate limit (sign-in 20/min); Swagger off in production; DB bound to localhost; `pnpm audit` clean | `security.int.spec.ts` |
| Demo-only features | passwordless sign-in and `PUT /simulation` (ops only) exist only while `DEMO_MODE` is not `false` | `security.int.spec.ts` |
| Customer app (add-on) | `/customer/*` routes skip the staff guard and use `CustomerGuard`: only a customer token (`typ: customer`) is accepted, and staff routes reject it (no `id` claim). Every read is scoped to the borrower's own applicant (others' ids return 404); passwords are salted scrypt hashes; sign-up/sign-in 10/min; borrowers see a plain stage and milestones, never scores, rules or staff names. A loan request needs a passed eKYC check (Tencent Cloud eKYC, or simulated); only the outcome is stored, never images or video; the provider redirect page echoes nothing | `customer.int.spec.ts`, `progress.spec.ts`, `tencent-ekyc.adapter.spec.ts` |

The UI hides actions a role cannot take, but nothing depends on that: every rule above holds against the raw API.

---

## 6. Three technical decisions

**D1. Money as integer centavos (`bigint`), not `numeric` or JS numbers.**
*Alternatives:* PostgreSQL `numeric(18,2)` with a decimal library end to end; JS `number`.
*Why:* integers cannot drift; sums and equality checks are exact, so "schedule total = principal + interest"
is a simple equality. `decimal.js` (40 digits) is used only inside the instalment formula, then rounded half-up.
JSON carries strings so no client turns them into floats. *Trade-off:* every display needs formatting and
every input needs parsing (`pesosToCentavos` rejects anything with more than 2 decimals); interest rates
must be whole basis points. *Risk:* a future product with sub-centavo rates or daily accrual. *Reconsider if*
the core's API uses a decimal type, in which case store `numeric` and keep the same rounding rule.
**Rounding rule:** instalment = P·r / (1 − (1+r)^−n) rounded half-up; each month's interest = balance·r rounded
half-up; principal = instalment − interest; the last month takes the remaining balance. Example: ₱150,000 at
24% over 24 months → ₱7,930.66 (exact 7,930.6646…).

**D2. Duplicate protection = client idempotency key + idempotent providers + DB uniqueness + row lock.**
*Alternatives:* status check only ("if BOOKED, refuse"); a distributed lock; an outbox with a background worker.
*Why:* a status check alone fails on a lost response — the core booked, we didn't record it, and the retry books
again. Each layer here covers a different failure: the **client key** turns a repeated API request into a replay,
and a key already used on another case gets `409 IDEMPOTENCY_KEY_REUSED`; the **provider key is server-side and
fixed per case** (booking request id for the core, loan account id for payments), so any retry — by any user,
with any client key — reaches the same core loan or payment after a timeout; the **row lock** with a
status re-check serialises concurrent requests; **unique constraints** are the last line if code is wrong.
Concurrent losers get the winner's result (same key) or `409 ALREADY_BOOKED`. *Trade-off:* clients should keep
their key until success (the UI stores one per case and action in `sessionStorage`) to get a replay instead of a
409. *Limitation:* holds within one database and assumes the real core honours idempotency keys. *Reconsider* for high volume or multiple services: an outbox and a booking
worker that owns retries.

**D3. Deterministic rules → points scorecard → bands, versioned, instead of an ML model.**
*Alternatives:* an ML model (logistic regression or gradient boosting) behind the same interface; an external
decision engine (PRD DEC-007).
*Why:* the brief values consistent, explainable and reproducible decisions over predictive power, and there is
no outcome data to train on (PRD AIS-003 cold start). The engine is a pure function `decide(inputs)`; policy
knockouts run first and the score cannot override them; the record stores the exact inputs (including the
bureau snapshot, the as-of date used for age, the kill-switch flag and the full ruleset thresholds) plus the
ruleset and scorecard versions, so `reproduce` re-runs it and compares. A provider outage is an input
(`{unavailable}`), so it is reproducible too. Thresholds are a versioned `rulesets` row changed only by
draft → test harness → second-user approval; each application is pinned to the version live when it was created,
and a SHADOW version is evaluated on every decision without acting. *Trade-off:* a crude scorecard (bureau score ±
tenure, DTI and file depth); scorecard *points* are still code (`scorecard-v2`), only thresholds are configurable.
*Risk:* a scorecard code change makes old decisions unreproducible — `reproduce` reports that instead of guessing.
*Reconsider* once there are outcomes: plug a model in behind the same function, in shadow mode first (PRD AIS-006).

---

## 7. Limitations and next steps

**Known limitations**
- Demo sign-in has no password or MFA, and `GET /auth/demo-users` lists staff to anyone: a demo-mode deployment
  is effectively public (synthetic data only, keep it behind a VPN or allowlist). `PUT /simulation` (ops only)
  switches are in memory and shared by all users. Both disappear with `DEMO_MODE=false`.
- The token is kept in browser storage, so an XSS bug would expose it (none found; React escapes output).
  Production should use an httpOnly SameSite cookie with CSRF protection and a CSP.
- No token revocation beyond the per-request role check; tokens last 8 hours.
- Provider calls run outside the DB transaction: two simultaneous submits may screen twice (only one
  decision is stored).
- Product terms and authority limits live in seed data (only policy thresholds are configurable); the kill switch
  takes effect immediately with no second approver, by design (PRD: "instantly").
- No withdrawal, expiry, notifications, documents, e-signature or offer acceptance.
- Simulated providers are deterministic fixtures keyed by applicant; real providers will be slower, flakier and
  return messier data.
- Single tenant, no field-level encryption of personal data.
- Large overrides do not require a second approver (PRD §8).
- The F2 statement analysis informs the reviewer; it does not change the stored decision or `verifiedIncomeCentavos` (an F3 input captured before the decision).
- New F4/F5/F7 tables reference their parent rows by id without database foreign keys (module isolation); integrity is enforced in the services.
- Loan officers share one queue and can act on each other's cases; there is no case assignment (PRD WF-002).
- The customer app (add-on, outside the PRD) has no email verification, password reset, MFA or push notifications; the
  app polls for progress. A request arrives as a consented draft that a loan officer submits for the decision.

**Next most valuable steps**
1. Real SSO/MFA via the WhiteBank backoffice module; restrict the simulation controls to non-production.
2. Product and rule configuration with versions and maker-checker (PRD P1), so credit risk can change thresholds without a deploy.
3. Booking outbox + worker that owns core retries and alerts on stuck `BOOKING_PENDING` cases.
4. Offer acceptance and e-signature before booking; borrower notifications.
5. Contract tests that run every simulator and real adapter against the same conformance suite (PRD IH-009).

---

## Appendix: how to verify

- `pnpm test`: 257 API tests (unit + integration against a real embedded PostgreSQL) and 18 web tests.
- F1 as in the PRD: Maria, ₱150,000 / 24 months → score 742 (A), auto-approved → offer ₱7,930.66/month signed →
  checklist passes → booked by two operations users → ₱150,000 disbursed; reconciliation all passing.
- Rule-to-test map: section 5. Demo script: `README.md`.
- `GET /applications/:id/reconciliation` cross-checks status, decision, approval, loan account, schedule and payout.
