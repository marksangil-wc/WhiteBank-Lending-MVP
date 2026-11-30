# Customer mobile app (deferred add-on, not in the PRD)

> **Deferred — not part of the submitted MVP.** The challenge is web only; this was an exploration kept in the repository. It is not used in the demo video.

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

## Identity verification (eKYC)

> Identity verification is **simulated** in the submitted build: `EKYC_PROVIDER` defaults to `simulated` and no Tencent keys are configured on the deployed environment, in line with the rule that every external service is simulated. The Tencent adapter was exercised against a Tencent sandbox during exploration only; the submitted build makes no real provider calls.
Before a borrower can request a loan they pass an identity check: ID document scan, liveness selfie and face match.
- **Provider:** Tencent Cloud eKYC (FaceID, global edition, web flow) when `EKYC_PROVIDER=tencent` and `TENCENT_SECRET_ID` /
  `TENCENT_SECRET_KEY` are set; otherwise (the default) a SIMULATED adapter behind the same `IdentityVerificationPort` (`ekyc` switch on the Simulated services page).
- **Flow:** `POST /customer/ekyc` calls `ApplyWebVerificationBizTokenIntl` (CheckMode 1 = OCR + liveness + face compare,
  `IDCardType` from `TENCENT_EKYC_ID_CARD_TYPE`, default `InternationalIDPassport`, `RedirectURL` = `<PUBLIC_API_URL>/customer/ekyc/complete`) and returns Tencent's `VerificationURL`; the app opens it in an
  in-app browser. Tencent sends the browser back to `/customer/ekyc/complete?token=…`, which records the outcome from
  `GetWebVerificationResultIntl` and shows a fixed "return to the app" page. The app also refreshes `GET /customer/ekyc/:id`.
- **Rule:** a loan request needs a PASSED check from the last 90 days (409 otherwise).
- **Stored:** status, Tencent's result message and code, face-match similarity, whether the document check passed, attempts.
  Never the selfie video, photos or card images Tencent returns. Requests are signed with TC3-HMAC-SHA256 (`customer/ekyc/tc3.ts`).
- **Staff:** the case page shows an "Identity verification" card for customer-app cases (`GET /applications/:id/identity-checks`,
  same visibility as the case).

## Wallet
The app shows the borrower's **WhiteBank Savings** account (SIMULATED): the same account an unsecured loan pays out to
(`payoutAccountFor` in `booking.service.ts`). `GET /customer/wallet` returns its number, the available balance and the
transactions: the loan disbursements credited to it. There is no opening balance or other money movement in this MVP.

## Endpoints
| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/customer/register` | public, 10/min | `{ email, password (8–72), fullName, dateOfBirth, monthlyIncomeCentavos, employer, employmentMonths, demoProfile? }` → `{ token, customer }`; 409 if the email is taken |
| POST | `/customer/sign-in` | public, 10/min | `{ email, password }` → `{ token, customer }`; 401 "Email or password is incorrect" |
| GET | `/customer/me` | customer token | the borrower's own profile |
| GET | `/customer/products` | customer token | unsecured products only (a home loan needs an appraisal arranged by staff) |
| POST | `/customer/applications` | customer token | `{ productId, amountCentavos, tenorMonths, purpose, consent: true }`; 400 outside product limits, 409 if a request for that product is still open |
| GET | `/customer/applications` | customer token | own requests, newest first |
| GET | `/customer/wallet` | customer token | WhiteBank Savings account, balance = disbursements credited to it, transactions newest first |
| POST | `/customer/ekyc` | customer token | starts an identity check → `{ id, status, …, verificationUrl }`; 503 when the provider is unavailable |
| GET | `/customer/ekyc/latest`, `/customer/ekyc/:id` | customer token | the borrower's check (empty body when none); a pending one is refreshed from the provider |
| GET | `/customer/ekyc/complete?token=` | public, 10/min | provider redirect target; records the outcome, shows a fixed page |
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
The Tencent eKYC request and result fields follow Tencent's docs; check them against a live sandbox call before relying on them.
