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

- `lib/main.dart` — app entry, routes to sign-in or home, sends a 401 back to sign-in
- `lib/api.dart` — API client, models, money helpers (centavos as strings, never doubles; rates in basis points)
- `lib/theme.dart` — brand colours, Material 3 theme, stage chip, required-field label
- `lib/screens/` — sign in, register, my loans, request a loan, request detail

The register form has a collapsed "Demo options" section that picks the simulated credit bureau profile (`prime`, `thin-file`, `high-dti`, `income-mismatch`, `sanctions-hit`).

## Check

```sh
flutter analyze
flutter test
```
