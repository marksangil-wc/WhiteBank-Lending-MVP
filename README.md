# WhiteBank Lending MVP

A personal loan, from application to booking: automated decision, referral review, approval within authority, and booking into a **simulated** core.

> Bureau, KYC/AML, core banking and disbursement are **simulated** inside this repo (`apps/api/src/simulators`), each behind a port in `packages/contracts`. No real provider is called. All data is synthetic.

## Stack
NestJS 11 + TypeORM + PostgreSQL (`apps/api`), Next.js 16 + React 19 + Tailwind 4 (`apps/web`), pnpm + Turborepo.

## Run locally
```bash
cp .env.example .env
pnpm install
pnpm db:up
pnpm db:migrate && pnpm db:seed
pnpm dev            # api :4000 (Swagger at /docs), web :3000
```

## Tests
```bash
pnpm test                               # unit + integration
pnpm --filter @whitebank/api test:unit  # unit only, no database
```
Integration tests boot the real Nest app over HTTP against a throwaway PostgreSQL started by
`embedded-postgres` (no Docker needed). Set `TEST_DATABASE_URL` to use your own server instead.

## API (Swagger at `/docs`)
| Step | Endpoint | Role |
|---|---|---|
| Create / submit | `POST /applications`, `POST /applications/:id/submit` | Loan officer |
| Recommend | `POST /applications/:id/recommend` | Loan officer |
| Approve / decline / escalate | `POST /applications/:id/decide`, `/escalate` | Approver |
| Prepare / confirm booking | `POST /applications/:id/booking/prepare`, `/booking/confirm` (Idempotency-Key) | Loan operations (two users) |
| Disburse | `POST /applications/:id/disburse` (Idempotency-Key) | Loan operations |
| Case, history, checks | `GET /applications/:id`, `/reconciliation`, `/decisions/:id/reproduce` | Any role that can see the case |
| Simulated failures | `PUT /simulation` `{ provider, mode }` | Any signed-in user (demo only) |

## Money
All amounts are integer centavos (`bigint`). Rounding and duplicate protection are documented in
[`docs/design-notes.md`](docs/design-notes.md).
