# WhiteBank Loans — customer mobile app (Flutter)

> **Deferred — not part of the submitted MVP.** The challenge is web only; this was an exploration kept in the repository. It is not used in the demo video.

Borrowers register or sign in, request a personal loan, list their requests, follow one request's progress up to disbursement, verify their identity (eKYC) and see the payout land in their WhiteBank Savings wallet. Staff process requests in the web app; this app has no other actions.

## Run

```sh
cd apps/mobile
flutter pub get
flutter run                                              # uses https://whitebank-lending-mvp.onrender.com
flutter run --dart-define=API_URL=http://localhost:4000  # local API (iOS simulator)
flutter run --dart-define=API_URL=http://10.0.2.2:4000   # local API (Android emulator)
```

- The Android emulator reaches your machine's `localhost` as `10.0.2.2`.
- Plain `http://` is allowed on Android **in debug builds only** (`android/app/src/debug/AndroidManifest.xml` sets `usesCleartextTraffic`). Release builds need HTTPS. The iOS simulator allows `http://localhost`.
- The free Render server can take ~50 s to wake. Requests time out after 60 s and the app shows "Waking up the server…" while a request is slow.

## Layout

- `lib/main.dart` — app entry, routes to the landing screen or home, sends a 401 back to sign-in
- `lib/api.dart` — API client, models, money helpers (centavos as strings, never doubles; rates in basis points)
- `lib/theme.dart` — design tokens, Material 3 theme, stage chip, stage → progress step mapping, required-field label
- `lib/screens/identity.dart` — Identity verification card on Review
- `lib/screens/common.dart` — black top bar with circular back button, wave page, pills, cards, label/value rows, waking banner
- `assets/` — hero photo, wave background and logomarks exported from Figma

## Screens

Design source: Figma: WhiteBank / Screens V2, loan path plus the Savings Account balance card (no transfers, bills, load, QR, assistant, notifications or bottom nav).

1. Landing (`landing.dart`) — hero, headline, Password Login, Register
2. Login (`sign_in.dart`) — email, password with show/hide, Continue
3. Register (`register.dart`) — account and income details, collapsed Demo options; success opens Congratulations (`success.dart`) → Home
4. Home (`home.dart`) — photo header with greeting and sign out, WhiteBank Savings wallet card (`GET /customer/wallet`: account last 4, available balance, "Simulated account"), one card per loan request with a 7-step progress bar, Our Services → Loan Services, Latest Transactions (wallet credits such as loan payouts); pull to refresh and refreshes when you come back from another screen
5. Loan Application (`loan_products.dart`) — one row per product
6. Loan form (`loan_form.dart`) — amount, tenor and purpose with range checks
7. Review (`review.dart`) — summary rows, Identity verification and the required consent; Submit request stays disabled until identity is verified (PASSED within 90 days) and consent is ticked, then sends `POST /customer/applications` (a 409 from the API is shown as is)
8. Receipt (`receipt.dart`) — reference, date, amount, tenor and status; View request or Go to Homepage
9. Loan Details (`detail.dart`) — amount header, loan details and account number (copy), Disbursement card once disbursed, progress tracker, latest activity; once disbursed, "Sent to" names the WhiteBank Savings account and View wallet returns to Home; refreshes every 20 s and on pull

The register form has a collapsed "Demo options" section that picks the simulated credit bureau profile (`prime`, `thin-file`, `high-dti`, `income-mismatch`, `sanctions-hit`).

## Identity verification (eKYC)

> Identity verification is **simulated** in the submitted build: `EKYC_PROVIDER` defaults to `simulated` and no Tencent keys are configured on the deployed environment, in line with the rule that every external service is simulated. The Tencent adapter was exercised against a Tencent sandbox during exploration only; the submitted build makes no real provider calls.

The API uses a simulated eKYC provider by default; a Tencent Cloud eKYC adapter (ID scan, liveness selfie, face match) exists but is switched off.

- Review loads `GET /customer/ekyc/latest` (an empty body means no check yet).
- Verify my identity calls `POST /customer/ekyc` and opens `verificationUrl` in an in-app browser (`url_launcher`, `LaunchMode.inAppBrowserView`: SFSafariViewController / Custom Tabs). Tencent's hosted page ends on the API's "Verification finished" page; in simulated mode the URL is that page directly.
- While the check is PENDING the card offers "I've finished", and the app re-fetches `GET /customer/ekyc/:id` when it resumes or the browser closes (up to 5 times, 2 s apart).
- FAILED shows the provider's message and Try again; a 503 shows the API's message.

## Check

```sh
flutter analyze
flutter test
flutter build ios --simulator --debug
```
