# WhiteBank Loans — customer mobile app (Flutter)

Borrowers register or sign in, request a personal loan, list their requests and follow one request's progress up to disbursement. Staff process requests in the web app; this app has no other actions.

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
- `lib/screens/common.dart` — black top bar with circular back button, wave page, pills, cards, label/value rows, waking banner
- `assets/` — hero photo, wave background and logomarks exported from Figma

## Screens

Design source: Figma: WhiteBank / Screens V2, loan path only (no savings, transfers, bills, load, QR, assistant, notifications or bottom nav).

1. Landing (`landing.dart`) — hero, headline, Password Login, Register
2. Login (`sign_in.dart`) — email, password with show/hide, Continue
3. Register (`register.dart`) — account and income details, collapsed Demo options; success opens Congratulations (`success.dart`) → Home
4. Home (`home.dart`) — photo header with greeting and sign out, one card per loan request with a 7-step progress bar, Our Services → Loan Services; pull to refresh
5. Loan Application (`loan_products.dart`) — one row per product
6. Loan form (`loan_form.dart`) — amount, tenor and purpose with range checks
7. Review (`review.dart`) — summary rows and the required consent; Submit request sends `POST /customer/applications`
8. Receipt (`receipt.dart`) — reference, date, amount, tenor and status; View request or Go to Homepage
9. Loan Details (`detail.dart`) — amount header, loan details and account number (copy), Disbursement card once disbursed, progress tracker, latest activity; refreshes every 20 s and on pull

The register form has a collapsed "Demo options" section that picks the simulated credit bureau profile (`prime`, `thin-file`, `high-dti`, `income-mismatch`, `sanctions-hit`).

## Check

```sh
flutter analyze
flutter test
flutter build ios --simulator --debug
```
