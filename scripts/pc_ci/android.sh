#!/bin/bash
# The TermFleet phone app built on Noam's PC by the runner (Assembly Line, .pc-ci.json), in place of
# .github/workflows/android.yml (Noam 13.12.2026: GitHub Actions is off; every check, build and release runs on his PC).
# Runs in a fresh copy of the repository at one commit, inside the runner's sandbox.
#
#   scripts/pc_ci/android.sh check     a pull request: wrapper checked, unsigned release build; publishes nothing
#   scripts/pc_ci/android.sh release   main: the same, signed, checked against termcontrol/app/assetlinks.json,
#                                      uploaded to the update server (APK first, version file second), kept as a GitHub release
#
# Release secrets come from Doppler through the runner (never a file of the repository): TERMFLEET_KEYSTORE_BASE64,
# TERMFLEET_KEYSTORE_PASSWORD, TERMFLEET_VPS_SSH_KEY (upload-only key), TERMFLEET_VPS_KNOWN_HOSTS, TERMFLEET_VPS_TARGET, GH_TOKEN.
# Optional TERMFLEET_HOST: another TermFleet address. Anything missing stops the release before anything is published.
set -euo pipefail
MODE="${1:?check or release}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT/android"
say() { echo "android: $*"; }
fail() { echo "android: FAILED: $*"; exit 1; }

# The wrapper jar runs during the build: it must be the one Gradle published (the workflow's wrapper-validation step).
# gradle/wrapper/wrapper-jar.trusted names its checksum and the Gradle release that published it; both are checked.
read -r want_jar jar_from < gradle/wrapper/wrapper-jar.trusted || fail "gradle/wrapper/wrapper-jar.trusted is missing"
got_jar="$(sha256sum gradle/wrapper/gradle-wrapper.jar | cut -d' ' -f1)"
[ "$got_jar" = "$want_jar" ] || fail "gradle-wrapper.jar is not the trusted one ($got_jar)"
published="$(curl -fsSL "https://services.gradle.org/distributions/gradle-${jar_from}-wrapper.jar.sha256")" \
  || fail "could not read Gradle's published checksum for $jar_from"
[ "$published" = "$want_jar" ] || fail "Gradle $jar_from did not publish this wrapper jar"
say "wrapper jar is Gradle $jar_from's"

if [ "$MODE" = check ]; then
  chmod +x gradlew
  ./gradlew --no-daemon assembleRelease -PversionName="0.0.0-pc.${PC_CI_SHA:0:7}" -PversionCode=1 || fail "the unsigned build"
  ls -la app/build/outputs/apk/release/
  say "OK (unsigned build, nothing published)"; exit 0
fi
[ "$MODE" = release ] || fail "unknown mode $MODE"

for v in TERMFLEET_KEYSTORE_BASE64 TERMFLEET_KEYSTORE_PASSWORD TERMFLEET_VPS_SSH_KEY TERMFLEET_VPS_KNOWN_HOSTS TERMFLEET_VPS_TARGET GH_TOKEN; do
  [ -n "${!v:-}" ] || fail "no $v from Doppler (.pc-ci.json secrets)"
done
now=$(date +%s)
code=$(( now / 60 ))
name="1.$(TZ=Asia/Jerusalem date -d "@$now" +%y%m%d.%H%M)"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
printf '%s' "$TERMFLEET_KEYSTORE_BASE64" | base64 -d > "$out/release.keystore"; chmod 600 "$out/release.keystore"
chmod +x gradlew
TERMFLEET_KEYSTORE_PATH="$out/release.keystore" env -u GH_TOKEN -u TERMFLEET_VPS_SSH_KEY \
  ./gradlew --no-daemon assembleRelease -PversionName="$name" -PversionCode="$code" \
  ${TERMFLEET_HOST:+-PtermfleetHost="$TERMFLEET_HOST"} || fail "the signed build"
rm -f "$out/release.keystore"
apk=app/build/outputs/apk/release/app-release.apk
[ -f "$apk" ] || fail "no APK at android/$apk"

apksigner="$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)/apksigner"
"$apksigner" verify --verbose "$apk" >/dev/null || fail "the signature does not verify"
got=$("$apksigner" verify --print-certs "$apk" | sed -n 's/.*SHA-256 digest: //p' | head -1 | tr a-f A-F | sed 's/../&:/g; s/:$//')
want=$(python3 -c "import json;print(json.load(open('../termcontrol/app/assetlinks.json'))[0]['target']['sha256_cert_fingerprints'][0])")
say "APK key: $got"; say "site key: $want"
[ "$got" = "$want" ] || fail "the APK is signed with a different key than termcontrol/app/assetlinks.json names"

# The key on the VPS may only write into the installers folder (rrsync). APK first, version file second,
# so a phone never sees a version whose APK is not there yet.
mkdir -p "$out/pub"
install -m 600 /dev/null "$out/vps_key" && printf '%s\n' "$TERMFLEET_VPS_SSH_KEY" > "$out/vps_key"
printf '%s\n' "$TERMFLEET_VPS_KNOWN_HOSTS" > "$out/known_hosts"
cp "$apk" "$out/pub/termfleet.apk"
sha=$(sha256sum "$out/pub/termfleet.apk" | cut -d' ' -f1)
printf '{"versionCode":%s,"versionName":"%s","sha256":"%s"}\n' "$code" "$name" "$sha" > "$out/pub/termfleet.json"
ssh_cmd="ssh -i $out/vps_key -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$out/known_hosts"
rsync -e "$ssh_cmd" "$out/pub/termfleet.apk" "$TERMFLEET_VPS_TARGET" || fail "upload of the APK"
rsync -e "$ssh_cmd" "$out/pub/termfleet.json" "$TERMFLEET_VPS_TARGET" || fail "upload of the version file"
cat "$out/pub/termfleet.json"
say "published $name on the update server"

# A copy as a GitHub release (free); the phones update from the update server, so a missing copy is said, not hidden.
cp "$apk" "$out/termfleet-android-$name.apk"
gh release create "android-v$name" "$out/termfleet-android-$name.apk" --repo endlessblink/termfleet-private --target "$PC_CI_SHA" \
  --title "TermFleet Android $name" --notes "TermFleet phone app $name, built on Noam's PC. Phones update themselves from the update server." \
  || fail "the GitHub release copy (the update server already has $name)"
say "OK: version $name"
