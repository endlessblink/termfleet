# TermFleet Android app

A thin Android app around the TermControl phone page (a Trusted Web Activity, made with
Bubblewrap's template). Chrome draws the page full screen, without an address bar, and
shows its notifications as TermFleet's own. The phone UI itself still lives in
`termcontrol/app/`; this folder only holds the Android shell, icons and settings.

- Address: `control.in-theflow.com` by default. Build with `-PtermfleetHost=...` (CI reads
  the `TERMFLEET_HOST` repository variable) for another TermFleet install.
- Full screen needs the site to serve `/.well-known/assetlinks.json` naming this app's
  signing key. The bridge serves `termcontrol/app/assetlinks.json` for that. If the key
  ever changes, update that file in the same change.
- Releases: every app change merged to main (or a tag `android-v*`) is built and signed by
  GitHub Actions (`.github/workflows/android.yml`), checked against `assetlinks.json`, and
  uploaded to the update server: `https://api.in-theflow.com/termfleet-app/termfleet.apk` and
  `termfleet.json` (`{"versionCode","versionName","sha256"}`), the same pattern as the other
  apps (Life-Boat, Health Coach). Version numbers: versionCode = minutes since 1970,
  versionName = 1.YYMMDD.HHMM. A GitHub release keeps a copy.
- Self-update: on every open and every 6 hours the app checks `termfleet.json`. A newer
  version shows a notification; tapping it downloads the APK, checks its sha256 and hands it to
  Android's installer. The first time, Android asks to allow installs from TermFleet.
- Signing key: kept off the repo, as Actions secrets `TERMFLEET_KEYSTORE_BASE64` and
  `TERMFLEET_KEYSTORE_PASSWORD`, with a backup on the owner's PC. Losing it means the app
  can never be updated in place again.
- Icons come from `public/brand/` (launcher and maskable icon) and
  `termcontrol/app/badge-96.png` (notification icon).
