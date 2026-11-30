# AI-Assisted Development and Verification Evidence

**Tool:** Claude Code (Claude Opus 5.5), the only AI tool used, including its review sub-agents. It read the brief,
PRD, prototype and Figma, and wrote code, tests and docs in slices. I directed every slice, reviewed it, and
approved each commit before it was pushed.

```mermaid
flowchart LR
  C[Context: brief, PRD,<br/>prototype, AGENTS.md rules] --> P[AI proposes plan<br/>I approve scope]
  P --> G[AI writes one slice<br/>+ tests]
  G --> V{Verify}
  V -->|tests on real PostgreSQL| T[Tests]
  V -->|independent check| X[Recompute / real provider]
  V -->|walk the flow| B[Browser / simulator]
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
| Tencent eKYC request built from docs | Real sandbox call: `IdCardType is required` | Document type always sent; unit test |

## What is AI-assisted vs owned by me

- **AI-assisted:** first drafts of code, tests and these notes; plan proposals; the debugging above.
- **Owned by me:** scope and deferrals, the assumptions (A1–A7), the authority and maker-checker rules, the
  choice of integer centavos and idempotency keys, which corrections to accept, and every commit. I can explain
  each rule and trace it through UI, API, database and tests without the tool.

## Limitations of this evidence

Verification is by automated tests (285 API, 22 web, 30 mobile), one independent calculation, AI review
agents, and manual walks in the browser and iOS simulator. No human code review or load test; concurrency is
proven on one PostgreSQL instance; real Tencent eKYC awaits account activation, so demos use the simulated check.
The session transcript is the full record.
