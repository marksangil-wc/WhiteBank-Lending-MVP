# WhiteBank Lending MVP

A personal loan, from application to booking: automated decision, referral review, approval within authority, and booking into a **simulated** core.

> Bureau, KYC/AML, core banking and disbursement are **simulated** inside this repo (`apps/api/src/simulators`), each behind a port in `packages/contracts`. No real provider is called. All data is synthetic.

## Deploy (Render)
Three resources in the **same region** (e.g. Singapore) so the API reaches the database over Render's private network.

1. **Postgres** – any plan. Copy its **Internal Database URL**.
2. **API – Web Service** (Node, repo root):
   - Build: `corepack enable && pnpm install --frozen-lockfile --prod=false && pnpm --filter @whitebank/contracts build && pnpm --filter @whitebank/api build`
   - Start: `cd apps/api && pnpm start:prod` (runs migrations, the idempotent seed, then the API)
   - Health check path: `/health`
   - Env: `DATABASE_URL` (internal URL), `JWT_SECRET` (generate, 32+ chars), `DEMO_MODE=true`, `NODE_ENV=production`,
     `TRUST_PROXY=1`, `WEB_ORIGIN=https://<web-service>.onrender.com`, `NODE_VERSION=22`
   - Optional, customer-app eKYC: `EKYC_PROVIDER=tencent` plus `TENCENT_SECRET_ID`, `TENCENT_SECRET_KEY`, `TENCENT_EKYC_REGION`
     (e.g. `ap-singapore`) and `PUBLIC_API_URL=https://<api-service>.onrender.com`. Otherwise the app uses a simulated eKYC.
3. **Web – Web Service** (Node, repo root):
   - Build: `corepack enable && pnpm install --frozen-lockfile --prod=false && pnpm --filter @whitebank/contracts build && pnpm --filter @whitebank/web build`
   - Start: `pnpm --filter @whitebank/web start`
   - Env: `NEXT_PUBLIC_API_URL=https://<api-service>.onrender.com` (baked in at build time: redeploy after changing it), `NODE_VERSION=22`

`--prod=false` keeps dev dependencies (TypeScript, Nest CLI types) when `NODE_ENV=production` is set. Free instances
sleep when idle: open both URLs a minute before a demo. Demo mode makes sign-in passwordless — synthetic data only.

## Docs
- [Product and technical design notes](docs/design-notes.md): scope, journey, diagrams, security boundaries, decisions, limitations
- [AI-assisted development evidence](docs/ai-evidence.md)
- Flow details: [F4 intake](docs/tracks/f4-intake.md), [F5 home loan and committee](docs/tracks/f5-home-loan.md), [F7 collections](docs/tracks/f7-collections.md)
- [Customer mobile app](docs/tracks/customer-app.md) (add-on, not in the PRD) and its [Flutter project](apps/mobile/README.md)

## Stack
NestJS 11 + TypeORM + PostgreSQL (`apps/api`), Next.js 16 + React 19 + Tailwind 4 (`apps/web`), Flutter customer app (`apps/mobile`), pnpm + Turborepo.

## Run locally
```bash
cp .env.example .env   # then set JWT_SECRET: openssl rand -hex 32 (the API won't start without it)
pnpm install
pnpm db:up          # Docker Postgres on :5433 …
# or: pnpm db:local # … same URL, embedded Postgres, no Docker (leave it running)
pnpm db:migrate && pnpm db:seed
pnpm dev            # api :4000 (Swagger at /docs), web :3000
```
Open http://localhost:3000, pick a seeded user (demo sign-in, no passwords). Switch roles any time from the role chip in the top bar.

Before recording a demo, reset to a clean seeded database (local databases only, refuses otherwise), then restart the API:
```bash
pnpm db:reset-demo
```

## Demo script
1. **F1** – Lea Officer: new application, Maria Santos, ₱150,000 / 24 months, tick borrower consent → auto-approved,
   score 742 (A). Lea: *Send for e-signature* (disclosure: ₱7,930.66/month, 26.82% effective). Oscar Ops: checklist
   passes → Prepare booking. Olive Ops Checker: Confirm and book loan → Disburse funds.
2. **F2** – Lea Officer: Joel Reyes, ₱200,000 / 36 months → referred at 612 (C), SLA clock running. *Request bank
   statements*, then *Record statements received* (simulated analysis confirms income). Recommend a counter-offer
   of ₱120,000 / 36. Ana Approver (₱150k limit): Approve. Lea sends the offer. Then book as in F1.
3. **Authority limit** – recommend Joel at ₱200,000: Ana is blocked and escalates; Sam Senior Approver approves.
4. **Failure** – as an operations user, *Simulated services* → core banking `timeout`. Olive confirms → warning, nothing duplicated.
   Set core back to `ok`, press Confirm again → booked with the same core loan. Case history shows both.
5. **Bureau outage** – an operations user sets bureau `outage`; Lea submits Maria → referred with `BUREAU_UNAVAILABLE`, not declined.
6. **F6 auto-decline** – submit Ramon Cruz, ₱50,000 / 12 months → auto-declined `SANCTIONS_MATCH`, read-only for
   lending staff (any recommendation returns 422), and escalated. Diane Yu (Compliance): *AML escalations* → record a review note.
7. **F3 branch-assisted** – Grace Lim (branch): assisted application for Liza Navarro, ₱300,000 / 36, *Save as draft*.
   On the case: *Scan payslip* (OCR reads ₱58,000 vs ₱70,000 declared → mismatch), *Confirm income*, *Submit* →
   referred `INCOME_MISMATCH`. Review continues as in F2.
8. **F8 rule change** – Celia Ortiz (credit risk): *Decisioning rules* → draft with auto-approve from 760, *Run test
   harness* (shows which past decisions change), *Submit*. Rafael Gomez: *Approve to shadow* (new decisions show the
   shadow outcome). Hannah Lopez (a third user): *Make live*; drafts created earlier keep ruleset-v1. *Pause automation* sends every new case
   to manual review.
9. **F4 file intake** – Lea Officer: *Email and file intake* → upload `docs/samples/intake-sample.csv` (3 created, 1 duplicate,
   3 invalid). Open a created draft → *Record borrower consent* → *Submit*.
10. **F5 home loan** – Lea: new application, product *Home Loan*, Carlo Mendoza, ₱4,500,000 / 240 months. Register the
    condo (title `CCT-SIM-0451`), *Order appraisal* (₱5.6M, LTV 80.4%), submit → referred `LTV_ABOVE_CAP`; recommend.
    Ana Approver: *Refer to committee*; Ana, Sam and Paolo vote → approved with conditions and minutes. Lea sends the
    offer; Oscar records lien and insurance; book as in F1 → paid to the developer.
11. **F7 collections** – Jun Ramos (collector): *Collections* → *Run delinquency* → Teresa Villanueva, 34 DPD (31–60).
    Log a call and a promise to pay (calls outside 08:00–20:00 Manila are refused). Propose a restructure; Ana approves
    → rebooked with an exact new schedule. Demo servicing controls (ops): *Demo → Servicing controls*.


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
| Create / submit | `POST /applications`, `POST /applications/:id/submit` | Loan or branch officer |
| Recommend | `POST /applications/:id/recommend` | Loan officer |
| Information request | `POST /applications/:id/information/request`, `/information/receive` | Loan officer |
| Withdraw | `POST /applications/:id/withdraw` `{ reason }` (draft, referred, waiting for documents) | Loan officer; branch officer for drafts |
| Payslip and income (F3) | `POST /applications/:id/documents/payslip`, `/verified-income` | Loan or branch officer |
| Decisioning rules and kill switch (F8) | `GET/POST /rulesets`, `/rulesets/:id/test`, `/submit`, `/approve`, `/reject`, `/shadow-report`, `POST /products/:id/kill-switch`, `GET /config-events` | Credit risk |
| File intake (F4) | `POST/GET /intake/batches`, `GET /intake/batches/:id`, `POST /applications/:id/consent` | Loan or branch officer |
| Collateral and committee (F5) | `GET/POST /applications/:id/collateral`, `/collateral/appraisal`, `/collateral/lien`, `/collateral/insurance`, `GET /committee`, `POST /committee/refer`, `/committee/vote` | Officer (collateral), ops (lien/insurance), approvers (committee) |
| Collections (F7) | `/collections/run-delinquency`, `/run-reminders`, `/collections/cases[/:id]`, `/actions`, `/restructure` (+`approve`/`reject`), `/write-off` (+`approve`/`reject`, `/recoveries`), `/collections/demo/*` (ops, demo mode) | Collector, officer, approver, ops |
| AML escalations | `GET /compliance/escalations`, `POST /compliance/escalations/:id/review` | Compliance |
| Offer and e-signature | `GET /applications/:id/offer`, `POST /applications/:id/offer/accept` | Loan officer (send) |
| Approve / decline / escalate | `POST /applications/:id/decide`, `/escalate` | Approver |
| Pre-booking checklist | `GET /applications/:id/booking/checklist` | Any role that can see the case |
| Prepare / confirm booking | `POST /applications/:id/booking/prepare`, `/booking/confirm` (Idempotency-Key) | Loan operations (two users) |
| Disburse | `POST /applications/:id/disburse` (Idempotency-Key) | Loan operations |
| Case, history, checks | `GET /applications/:id`, `/loan-account`, `/reconciliation`, `/decisions/:id/reproduce` | Any role that can see the case |
| Simulated failures | `PUT /simulation` `{ provider, mode }` | Loan operations (demo mode only) |
| Customer app (add-on) | `POST /customer/register`, `/customer/sign-in`; `GET /customer/me`, `/customer/products`, `/customer/wallet`, `/customer/applications[/:id]`; `POST /customer/applications`; eKYC `POST /customer/ekyc`, `GET /customer/ekyc/latest`, `/customer/ekyc/:id`, `/customer/ekyc/complete` (provider redirect) | Borrower (customer token, own data only) |
| Identity checks on a case | `GET /applications/:id/identity-checks` | Any role that can see the case |

## Security settings
- `JWT_SECRET` is required (32+ random characters); there is no fallback. Tokens carry only the user id; the role
  is re-read from the database on every request.
- `DEMO_MODE=true` enables passwordless demo sign-in and the provider failure switches. Set `DEMO_MODE=false`
  anywhere that isn't a demo; both then return 404. Treat a demo-mode deployment as public: synthetic data only.
- Helmet security headers, a per-client rate limit (`THROTTLE_LIMIT`, default 300/min; demo sign-in 20/min), and
  Swagger only when `NODE_ENV` is not `production`. Intake uploads are limited separately (`INTAKE_UPLOAD_LIMIT`, default 10/min), and so are customer-app sign-up and sign-in
  (`CUSTOMER_AUTH_LIMIT`, default 10/min).
- Customer-app passwords are stored as salted scrypt hashes. Customer and staff tokens are different kinds: a customer
  token is refused on every staff route and a staff token on every customer route.
- Docker Postgres listens on `127.0.0.1` only; set `POSTGRES_PASSWORD` to change the default.

## Money
All amounts are integer centavos (`bigint`). Rounding and duplicate protection are documented in
[`docs/design-notes.md`](docs/design-notes.md).
