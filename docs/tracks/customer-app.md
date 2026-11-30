# Customer mobile app (add-on, not in the PRD)

A small Flutter app (`apps/mobile`) for borrowers. It only **requests** loans and **shows progress**; every
decision and action stays with staff in the web app.

## Flow
1. The borrower signs up (name, date of birth, employer, months employed, monthly income, email, password) or signs in.
   Sign-up creates an `Applicant` and a `CustomerAccount`.
2. They request a Personal Loan (amount, tenor, purpose) and tick consent. The API checks the product limits and that
   they have no open request for that product, then creates a **consented `DRAFT` with channel `MOBILE`** through the
   same `ApplicationsService.insertDraft` staff use. The case has no staff creator; its history names the borrower
   ("Rico Bautista (borrower, customer app)").
3. Loan officers see it in their queue, tagged **Customer app**, and process it like any case: submit for the automated
   decision, review, approval, offer, booking and disbursement.
4. The app shows the borrower a plain stage, a 7-step tracker, dated milestones, the signed offer, the loan account and
   the disbursement. It never shows scores, rule results, reason codes or staff names.

| Internal status | Borrower sees |
|---|---|
| DRAFT | Received |
| SUBMITTED | Checking |
| REFERRED, RECOMMENDED, ESCALATED, COMMITTEE_REVIEW | Under review |
| INFO_REQUESTED | Documents needed |
| AUTO_APPROVED, APPROVED | Approved |
| AUTO_DECLINED, DECLINED | Not approved |
| OFFER_ACCEPTED | Offer signed |
| BOOKING_PENDING, BOOKED | Preparing loan |
| DISBURSED | Disbursed |
| WITHDRAWN | Withdrawn |

## Endpoints
| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/customer/register` | public, 10/min | `{ email, password (8–72), fullName, dateOfBirth, monthlyIncomeCentavos, employer, employmentMonths, demoProfile? }` → `{ token, customer }`; 409 if the email is taken |
| POST | `/customer/sign-in` | public, 10/min | `{ email, password }` → `{ token, customer }`; 401 "Email or password is incorrect" |
| GET | `/customer/me` | customer token | the borrower's own profile |
| GET | `/customer/products` | customer token | unsecured products only (a home loan needs an appraisal arranged by staff) |
| POST | `/customer/applications` | customer token | `{ productId, amountCentavos, tenorMonths, purpose, consent: true }`; 400 outside product limits, 409 if a request for that product is still open |
| GET | `/customer/applications` | customer token | own requests, newest first |
| GET | `/customer/applications/:id` | customer token | own request with `stageDescription`, `steps`, `timeline`, `offer`, `loanAccount`, `disbursement` (payout account masked); 404 for anyone else's |

## Security
- Customer and staff tokens are separate kinds: a customer token carries `{ cid, typ: 'customer' }`, a staff token
  `{ id }`. The staff guard refuses tokens without `id`; `CustomerGuard` refuses tokens without `typ: 'customer'`.
  Both re-read their account from the database on every request.
- Passwords: salted scrypt (64-byte key), constant-time compare; sign-in hashes even for unknown emails so timing
  doesn't reveal who has an account. Emails are stored lower-cased.
- `demoProfile` picks a **simulated** bureau profile and is ignored when `DEMO_MODE=false` (new customers get `prime`).
- Sign-up and sign-in: `CUSTOMER_AUTH_LIMIT` per client per minute (default 10).

## Data
- `customer_accounts` (migration `1796050000000-CustomerApp`): id, unique email, password hash, unique `applicantId`.
- `applications.channel` gains `MOBILE`; `applications.createdById` was already nullable and is null for app requests.

## Tests
- `customer/progress.spec.ts`: stage mapping, step tracker (declined and withdrawn stop where they were), timeline,
  masking, password hashing.
- `customer/customer.int.spec.ts`: sign-up/sign-in and validation, token separation both ways, product limits and
  consent, MOBILE draft visible to staff with the borrower in its history, duplicate request 409, other borrowers get
  404, and the full path to disbursement as the borrower sees it.

## Limitations
No email verification, password reset, MFA or push notifications (the app refreshes every 20 s while a request is
open). The borrower cannot sign the offer, upload documents or withdraw in the app; staff do those in the web app.
