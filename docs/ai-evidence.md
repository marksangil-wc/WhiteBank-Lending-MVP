# AI-Assisted Development and Verification Evidence

**Tool:** Claude Code (Claude Opus 5.5) and its review sub-agents, the only AI used. It wrote code, tests and docs
in slices; I directed and reviewed each slice and approved every commit.

```mermaid
flowchart LR
  C[Context: brief, PRD,<br/>prototype, AGENTS.md rules] --> P[AI proposes plan<br/>I approve scope]
  P --> G[AI writes one slice<br/>+ tests]
  G --> V{Verify}
  V -->|tests on real PostgreSQL| T[Tests]
  V -->|independent check| X[Recompute]
  V -->|walk the flow| B[Browser]
  T & X & B -->|fails| F[Fix the code or<br/>reject the AI's assumption]
  F --> V
  T & X & B -->|passes| R[I review the diff,<br/>approve the commit]
```

**Rules given up front** (`AGENTS.md`): backend enforces every rule, money in integer centavos, providers behind
ports with failure switches, tests with each change, no commit or push without my go-ahead.

## Reviewed output: the schedule calculation

The AI's `amortize()` test expected **₱7,930.67** for ₱150,000 at 24% over 24 months; the code returned ₱7,930.66.
I recomputed it independently (Python `Decimal`, 50 digits): 7,930.6646 → **₱7,930.66**. The code was right and the
AI's hand-computed expectation was wrong, so the test was corrected. Property tests now check that principal sums
exactly to the loan for several amounts, rates (including 0%) and tenors.

## Other corrections

| What the AI produced | How it was caught | Correction |
|---|---|---|
| Check-then-insert idempotency in the simulated core | Concurrent-confirm test returned 500 | Lost race handled: same key → original loan, different key → 409 |
| Approver could approve a sanctions decline after a decline recommendation | Independent review agents; reproduced | Hard-decline check also at the approver's decision; regression test |
| Provider idempotency keyed by the client's key only | Same review: reuse across cases → 500 | Server-side key per case; three regression tests |
| Schedule returned only by the confirm call | Browser check: gone after refresh | `GET /applications/:id/loan-account` + test |

## What is AI-assisted vs owned by me

- **What I used AI for:** analysing the brief, planning, and drafting the codebase. I also used it heavily for
  bug hunts and security testing, and to pull the mobile design assets from Figma through its connector.
- **What I decided:** the scope and limitations, the design system, keeping eKYC simulated for the demo, and
  which AI suggestions to accept or reject.
- **How I checked it:** I tested each step from the start, against what was proposed, implemented and suggested.
  I can explain any rule in this app and trace it from the screen to the database.

## Limitations of this evidence

Verification is by automated tests (286 API, 22 web; the deferred mobile app has its own 30), one independent
calculation, AI review agents, and manual walks in the browser. No human code review or load test; concurrency is
proven on one PostgreSQL instance.
The session transcript is the full record.
