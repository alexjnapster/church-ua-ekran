# Voice control for the hall screens (trial)

`match.js` turns recognised text (uk, ru, en) into a Bible passage, a next/previous step or a song.
`page.html` is the phone test page. It needs, beside it: `match.js`, `books-more.js`, `assets/www/books.js`,
`songs.json` (`[{n, title, first}]`), and from https://dkaraush.github.io/tinyasr/ the two `tinyasr*.wasm` builds,
`models/en-ru-uk.tzf.gz` as `model.bin` and `models/silero_vad.onnx.gz` as `vad.bin`.

tinyasr and its models are GPL-3.0-or-later. Before they go into anything distributed (the APK, a public page),
the owner has to decide about publishing source.

## The button on the phone remote

`remote.html` loads `voice/voice.js` only over https. It needs `match.js`, `books-more.js`, `asr-worker.js` and
`model/` (the two wasm builds, `model.bin`, `vad.bin`; not committed). `publish-web.sh` does not copy `voice/`
yet, so nothing is shipped until the owner decides about the GPL.

Tests: `node voice/match.test.js`, `node voice/remote-voice-check.js`
