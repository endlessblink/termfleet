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
- Releases: bump `android/version.txt` and merge to main (or push a tag `android-vX.Y.Z`). GitHub Actions (`.github/workflows/android.yml`)
  builds, signs, checks the key against `assetlinks.json` and publishes
  `termfleet-android-X.Y.Z.apk` as a GitHub release. Obtainium on the phone installs and
  updates from those releases.
- Signing key: kept off the repo, as Actions secrets `TERMFLEET_KEYSTORE_BASE64` and
  `TERMFLEET_KEYSTORE_PASSWORD`, with a backup on the owner's PC. Losing it means the app
  can never be updated in place again.
- Icons come from `public/brand/` (launcher and maskable icon) and
  `termcontrol/app/badge-96.png` (notification icon).
