#!/bin/bash
# Copies the one hall-screen UI (assets/www) to Church UA: /ekran/ (browser, MSX, Cast receiver) and
# /cast/receiver.html (the Google Cast custom receiver, App ID E49E4FD1). Run on every release with the APK.
set -e
cd "$(dirname "$0")/.."
REPO=${1:-/home/claude/uachurches-19c86aba}
rm -rf "$REPO/public/ekran" && mkdir -p "$REPO/public/ekran" "$REPO/public/cast"
cp -r assets/www/app.js assets/www/app.css assets/www/qrcode.js assets/www/books.js assets/www/demo.js assets/www/alert-state.js assets/www/msx.js assets/www/relay.js assets/www/remote.html assets/www/sw.js assets/www/player.html assets/www/fonts "$REPO/public/ekran/"
# Voice control: the scripts only. The speech model is served by GitHub Pages (voice/README.md), not by Church UA.
mkdir -p "$REPO/public/ekran/voice"
cp voice/voice.js voice/asr-worker.js voice/match.js voice/books-more.js LICENSE "$REPO/public/ekran/voice/"
# ?v=<version> on every script and the stylesheet: a TV that keeps index.html for its 5-minute cache never mixes
# a new app.js with an old app.css right after a release
VER=$(sed -n 's/.*android:versionName="\([^"]*\)".*/\1/p' AndroidManifest.xml)
sed -e 's#<title>Church UA Екран</title>#<title>Church UA Екран</title>\n<meta name="robots" content="noindex">#' \
  -e "s#\(src\|href\)=\"\([a-z-]*\.\(js\|css\)\)\"#\1=\"\2?v=$VER\"#g" assets/www/index.html > "$REPO/public/ekran/index.html"
node tools/css-fallback.js assets/www/app.css "$REPO/public/ekran/app.css"
sed -e "s#\\(src\\|href\\)=\"\\([a-z-]*\\.\\(js\\|css\\)\\)\"#\\1=\"\\2?v=$VER\"#g" web/receiver.html > "$REPO/public/cast/receiver.html"
echo "publish-web: $(du -sh "$REPO/public/ekran" | cut -f1) to $REPO/public/ekran + cast/receiver.html"
