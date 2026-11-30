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

## Money
Integer centavos in `bigint` columns, strings in JSON. Schedule rounding: see `apps/api/src/money/amortization.ts`.

## Concurrency limitation
Row locks serialise actions on one case within one PostgreSQL database. Provider calls happen outside the
lock, so a case may be screened twice if submitted twice at once; only one decision is stored.
