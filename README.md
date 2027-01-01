# Church UA Екран — Android app for church hall screens

One APK for Android TV / Google TV boxes, TVs with Android, projector sticks and tablets (Android 5.0+).
Package `ua.church.kiosk`. The version lives in `AndroidManifest.xml` (versionCode / versionName).

## What it does
- **Pairs with Church UA** using the same code flow as churches.tools/tv: the screen shows a 6-letter code
  and a QR → a manager opens Church UA → Екрани → Додати екран, enters the code (or scans the QR) → the
  screen switches itself on within seconds. No sign-in on the TV.
- **Hall autopilot** from the church's feed: countdown 30 min before a service, order of service with the
  current item during it, then a rotation of the week schedule, events, announcements, verse, giving (QR +
  campaign progress), birthdays, prayers, newcomer info, manager items and polls — in the order the manager
  set for this screen in Church UA.
- **Presentation**: a slide of «Презентація» in the order of service arrives as a picture and fills any screen whole.
- **Live**: song lyrics follow the worship leader stanza by stanza (refrain after each verse), scripture
  reference, silence, slides, polls/questions with live bars and a join QR, «Чорний» and «Логотип».
- **Songbook**: number pad (remote digits work anywhere), songbooks, «Сьогодні» set, full-screen presenter
  (◀ ▶ stanzas, ▲ ▼ size). Needs a Church UA API key with `songs:read` (Адмін → API-ключі), then
  every song is saved on the device.
- **Offline**: the last feed, live slide and the whole songbook are kept in the app's storage; with no
  internet the screen keeps showing them with an «Офлайн · дані від HH:MM» badge and recovers by itself.
- **Kiosk**: keeps the screen on, full screen, starts after a power cut, can be the device's Home app,
  Back never quits, watchdog reloads a frozen page, night sleep and «Чорний» from Church UA settings.
- **Church UA онлайн**: opens churches.tools/tv with the same screen (official look) and the
  presentation/quiz code page.
- **Demo mode** to try it before pairing.

## Remote
OK — menu · 0–9 — song by number · ◀ ▶ — previous/next slide · BACK — back/menu. Touch works on tablets
(tap the ≡ button, swipe slides and stanzas).

## Install
`adb install -r church-ua-ekran.apk` (or copy the APK to a USB stick / open it on the device with
«Невідомі джерела» allowed). For autostart on Android 10+ allow «Показ поверх інших застосунків»
(the app opens that page when you switch autostart on; or `adb shell appops set ua.church.kiosk SYSTEM_ALERT_WINDOW allow`).

## Build
`bash build.sh` → `out/church-ua-ekran.apk`. Ubuntu: `apt install aapt apksigner dalvik-exchange zipalign
android-sdk-platform-23`. **Keep `keystore/church-ua-ekran.jks`**: updates must be signed with the same key.
The keystore and its password (`$KSPASS` or `keystore/kspass`) are never committed; they live in the project files backup.
Every build first runs the alert-state tests, `tools/layout-check.js` (no clipping on any screen), `tools/offline-check.js`
(a week without internet) and `tools/net-flap-check.js` (3 hours of outages), and adds plain CSS copies for older TVs
(`tools/css-fallback.js`).
UI lives in `assets/www` (index.html, app.css, app.js, demo.js); preview in a browser with
`index.html?demo=1` (`&phase=before|during`, `&live=song|poll|scripture`, `&screen=songs|settings|week|events|give`).

## Media Station X (Samsung / LG), Google Cast, browsers
The same `assets/www` UI runs everywhere. `bash tools/publish-web.sh [church-ua-repo]` copies it to the Church UA repo:
`public/ekran/` (browser, MSX with `?msx=1`, Cast) and `public/cast/receiver.html` (Cast receiver, App ID E49E4FD1).
`assets/www/msx.js` is the thin MSX key layer (inert without `?msx=1`). The MSX start files are served by Church UA
from `public/msx/` (`start.json`, `content.json`, `keys.json`); a copy is kept in `msx/` here for reference.
On the TV: Media Station X → Settings → Start Parameter → `churches.tools`.
`assets/www/sw.js` (web only, scope `/ekran/`) keeps the page on the TV, so it opens when the site is down, slow (over 4 s)
or the internet is gone; network first, so a release is used at once. Checked by `tools/offline-start-check.js`.

## Release
Bump `AndroidManifest.xml`, `bash build.sh`, then in the Church UA repo: the APK in `public/kiosk/`, `public/kiosk/manifest.json`
(code, version, url, sha256), the `/kiosk/download` line in `public/_redirects`, `KIOSK_LATEST_CODE/VERSION` in
`src/lib/screens/kiosk-app.ts`, and `tools/publish-web.sh`. Android and MSX always release together with one version.

## Licence

GPL-3.0-or-later (`LICENSE`). Voice control (`voice/`) uses [tinyasr](https://github.com/dkaraush/tinyasr)
(code and speech models, GPL-3.0-or-later; voice activity detection: Silero VAD, MIT). Included third-party files
keep their own licences: `assets/www/qrcode.js` (MIT, Kazuhiko Arase), the Lora and Manrope fonts (SIL OFL).
This covers the screen app and its phone remote, not the Church UA service they connect to.
