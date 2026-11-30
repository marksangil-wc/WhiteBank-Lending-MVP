# AI-Assisted Development and Verification Evidence

**Tool:** Claude Code (Claude Opus 5.5), the only AI tool used. It read the brief, PRD and prototype, and wrote
code, tests and docs in slices. I directed every slice, reviewed it, and approved each commit before it was pushed.

```mermaid
flowchart LR
  C[Context: brief, PRD,<br/>prototype, AGENTS.md rules] --> P[AI proposes plan<br/>I approve scope]
  P --> G[AI writes one slice<br/>+ tests]
  G --> V{Verify}
  V -->|unit + integration tests<br/>real PostgreSQL| T[Tests]
  V -->|independent calculation| X[Python Decimal check]
  V -->|walk the flow| B[Browser check]
  T & X & B -->|fails| F[Correct: fix code or<br/>reject the AI's assumption]
  F --> V
  T & X & B -->|passes| R[I review diff,<br/>approve commit]
```

**Context given.** The challenge mechanics, PRD excerpt and prototype; `AGENTS.md` rules (backend enforces all
rules, money in integer centavos, every provider behind a port with a failure switch, every status change logged,
tests with every change); and approval gates: no commit or push without my go-ahead.

## Reviewed output: schedule calculation and its test

The AI wrote `amortize()` (integer centavos, half-up rounding, last month absorbs the remainder) and a test
expecting **₱7,930.67** for ₱150,000 at 24% over 24 months. The test failed: the code returned ₱7,930.66.

**Verification.** Instead of trusting either side, I recomputed it independently with Python `Decimal` at
50-digit precision: 7,930.6646 → ₱7,930.66. **The code was right; the AI's hand-computed test value was
wrong.** The test was corrected, not the code. Five property tests now check, for different amounts, rates
(including 0%) and tenors, that principal sums exactly to the loan and totals equal principal + interest.

## Other corrections and risk checks

| What the AI produced | How it was caught | Correction |
|---|---|---|
| Simulated core with check-then-insert idempotency | Concurrent-confirm test returned **500** (unique violation), though no duplicate was created | Simulators now handle the lost race: same key → original loan; different key → 409 |
| Data source read `DATABASE_URL` at import | Two test suites migrated the same database in parallel and failed | App reads the URL at startup; each suite gets its own database |
| `as never` cast to silence a type error | Self-review against the no-silenced-checks rule, before commit | Replaced with the real `PostgresConnectionOptions` type |
| Booking schedule only in the confirm response | Browser check: schedule vanished after refresh (persistence requirement) | Added `GET /applications/:id/loan-account` and a test |
| Approver could approve a sanctions decline after a *decline* recommendation | Independent review agents, then reproduced (201 APPROVED) | Hard-decline check also at the approver's decision; regression test |
| Provider idempotency keyed by client key only | Same review: key reuse across cases → 500; timeout + new key → stuck | Server-side provider key per case; 409 on reuse; three regression tests that fail on the old code |

## What is AI-assisted vs owned by me

- **AI-assisted:** first drafts of code, tests and these notes; plan proposals; the debugging above.
- **Owned by me:** scope and deferrals, the assumptions (A1–A7), the authority and maker-checker rules, the
  choice of integer centavos and idempotency keys, which corrections to accept, and every commit. I can explain
  each rule and trace it through UI, API, database and tests without the tool.

## Limitations of this evidence

Verification is by automated tests (170 API, 18 web), one independent calculation, an independent multi-agent code review, and manual browser walks of F2,
the failure retry and phone layout; there is no human code review or load test. The concurrency tests prove
behaviour on one PostgreSQL instance only. The AI session transcript is the full record; this page summarises it.
