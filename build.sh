#!/bin/bash
# Builds church-ua-ekran.apk with only Ubuntu packages (aapt, dalvik-exchange, zipalign, apksigner,
# android-sdk-platform-23) or the Android SDK on a Mac: set SDK_JAR/AAPT/DX/ZIPALIGN/APKSIGNER to override.
#   bash build.sh            -> out/church-ua-ekran.apk
# Signing key: $KEYSTORE (default keystore/church-ua-ekran.jks next to this script). Keep it: every update of
# the app must be signed with the same key, or Android refuses to install it over the old one.
set -euo pipefail
cd "$(dirname "$0")"
SDK_JAR="${SDK_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}"
AAPT="${AAPT:-aapt}"; DX="${DX:-dalvik-exchange}"; ZIPALIGN="${ZIPALIGN:-zipalign}"; APKSIGNER="${APKSIGNER:-apksigner}"
KEYSTORE="${KEYSTORE:-keystore/church-ua-ekran.jks}"; # the keystore password comes from $KSPASS or keystore/kspass (both kept out of git, like the keystore itself)
KSPASS="${KSPASS:-$(cat keystore/kspass 2>/dev/null || true)}"; [[ -n "$KSPASS" ]] || { echo "set KSPASS or keystore/kspass"; exit 1; }
# every build first proves the screens: nothing outside the TV safe area, clipped, cut with «…» or overlapping
# (tools/layout-check.js, 33 screens x 5 TV sizes x normal/long texts). SKIP_LAYOUT=1: a rebuild after a full run,
# when only a small change came since and its own checks passed (owner, 1 Jan 2027: one full run per version). The alert checks always run.
# alert safety rules (KIOSK-ALERTS-SAFETY): the state machine must pass its transition tests on every build
node --test tools/alert-state.test.js >/dev/null || { node --test tools/alert-state.test.js | grep -E "not ok|Error" ; echo "alert-state tests failed"; exit 1; }
node tools/alert-public-check.js assets/www || { echo "public alert check failed"; exit 1; }
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/layout-check.js assets/www ${LAYOUT_SHOTS:+--shots "$LAYOUT_SHOTS" --all-shots} || { echo "layout check failed: fix before release"; exit 1; }; fi
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/birthday-check.js assets/www || { echo "birthday check failed"; exit 1; }; fi
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/offline-check.js assets/www || { echo "week-offline check failed"; exit 1; }; fi
# the internet dropping and returning (and Church UA answering 500) for 3 hours: back online every time, no piling timers
# the Samsung/LG remote inside Media Station X: OK, digits, colour keys and arrows land where they should
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/msx-keys-check.js assets/www || { echo "MSX keys check failed"; exit 1; }; fi
# the TVX plugin library is Media Station X's own (npm tvx-plugin); it is used for this check only and never shipped
MSXLIB=tools/vendor-test/tvx-plugin-module.min.js
if [[ "${SKIP_LAYOUT:-0}" != 1 && ! -f "$MSXLIB" ]]; then mkdir -p tools/vendor-test; (cd tools/vendor-test && npm pack --silent tvx-plugin@1.1.79 >/dev/null 2>&1 && tar -xzf tvx-plugin-1.1.79.tgz --strip-components=1 package/tvx-plugin-module.min.js; rm -f tvx-plugin-*.tgz) || true; fi
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/msx-host-check.js assets/www || { echo "MSX host check failed"; exit 1; }; fi
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/net-flap-check.js assets/www || { echo "network flap check failed"; exit 1; }; fi
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/offline-start-check.js assets/www || { echo "offline start check failed"; exit 1; }; fi
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/songs-sync-check.js assets/www || { echo "songbook sync check failed"; exit 1; }; fi
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/live-lag-check.js assets/www || { echo "live lag check failed"; exit 1; }; fi
# the phone remote: Bible picker, verse steps, live picture; and the screen never sleeps under a person's hands
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/remote-check.js assets/www || { echo "phone remote check failed"; exit 1; }; fi
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/collection-check.js assets/www || { echo "song collections check failed"; exit 1; }; fi
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/service-check.js assets/www || { echo "service remote check failed"; exit 1; }; fi
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/dock-check.js assets/www || { echo "remote bar check failed"; exit 1; }; fi
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/ann-check.js assets/www || { echo "announcements check failed"; exit 1; }; fi
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/web-remote-check.js assets/www || { echo "web phone remote check failed"; exit 1; }; fi
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/choices-check.js assets/www || { echo "choices check failed (text size, translation, songbook, settings page)"; exit 1; }; fi
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/langs-check.js assets/www || { echo "Bible languages check failed"; exit 1; }; fi
node tools/numbering-check.js assets/www || { echo "Bible numbering check failed"; exit 1; }
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/bible-tv-check.js assets/www || { echo "TV Bible picker check failed"; exit 1; }; fi
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/church-link-check.js assets/www || { echo "Church UA link check failed"; exit 1; }; fi
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/subs-check.js assets/www || { echo "subtitles in prayer check failed"; exit 1; }; fi
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/moved-check.js assets/www || { echo "moved slide text check failed"; exit 1; }; fi
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/deck-check.js assets/www || { echo "presentation slide check failed"; exit 1; }; fi
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/listen-check.js assets/www || { echo "listen button check failed"; exit 1; }; fi
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/session-check.js assets/www || { echo "remote session check failed"; exit 1; }; fi
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/steady-check.js assets/www || { echo "steady screen check failed"; exit 1; }; fi
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/awake-check.js assets/www || { echo "awake check failed"; exit 1; }; fi
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/readability-check.js assets/www || { echo "readability check failed"; exit 1; }; fi
if [[ "${SKIP_LAYOUT:-0}" != 1 ]]; then node tools/soak-check.js assets/www || { echo "48-hour soak check failed"; exit 1; }; fi
rm -rf out && mkdir -p out/classes out/gen
# older TV and WebView engines without CSS variables get plain copies (tools/css-fallback.js) in the packaged copy
cp -r assets out/assets && node tools/css-fallback.js assets/www/app.css out/assets/www/app.css
"$AAPT" package -f -m -0 arsc -0 woff2 -M AndroidManifest.xml -S res -A out/assets -I "$SDK_JAR" -J out/gen -F out/unsigned.apk
mkdir -p out/stubs && javac -nowarn -source 8 -target 8 -bootclasspath "$SDK_JAR" -d out/stubs $(find stubs -name '*.java') 2>&1 | grep -vE "warning|Picked up" || true
javac -nowarn -source 8 -target 8 -bootclasspath "$SDK_JAR" -classpath "$SDK_JAR:out/stubs" -d out/classes $(find src out/gen -name '*.java') 2>&1 | grep -vE "warning|Picked up" || true
[[ -f out/classes/ua/church/kiosk/MainActivity.class ]] || { echo "javac failed"; exit 1; }
"$DX" --dex --min-sdk-version=21 --output=out/classes.dex out/classes
(cd out && zip -q -0 unsigned.apk classes.dex)
"$ZIPALIGN" -f -p 4 out/unsigned.apk out/aligned.apk
if [[ ! -f "$KEYSTORE" ]]; then
  mkdir -p "$(dirname "$KEYSTORE")"
  keytool -genkeypair -keystore "$KEYSTORE" -storepass "$KSPASS" -keypass "$KSPASS" -alias ekran \
    -keyalg RSA -keysize 3072 -validity 12000 -dname "CN=Church UA Ekran, O=Church UA, C=UA" >/dev/null 2>&1
fi
"$APKSIGNER" sign --ks "$KEYSTORE" --ks-pass pass:"$KSPASS" --key-pass pass:"$KSPASS" --ks-key-alias ekran \
  --min-sdk-version 21 --out out/church-ua-ekran.apk out/aligned.apk
"$APKSIGNER" verify --verbose out/church-ua-ekran.apk | head -5
ls -la out/church-ua-ekran.apk
