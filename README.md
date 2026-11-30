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

## Money
All amounts are integer centavos (`bigint`). The rounding rule is documented in `docs/design-notes.md` (to come with the booking slice).
