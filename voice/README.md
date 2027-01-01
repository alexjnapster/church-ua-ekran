# Voice control for the hall screens (trial)

`match.js` turns recognised text (uk, ru, en) into a Bible passage, a next/previous step or a song.
`page.html` is the phone test page. It needs, beside it: `match.js`, `books-more.js`, `assets/www/books.js`,
`songs.json` (`[{n, title, first}]`), and from https://dkaraush.github.io/tinyasr/ the two `tinyasr*.wasm` builds,
`models/en-ru-uk.tzf.gz` as `model.bin` and `models/silero_vad.onnx.gz` as `vad.bin`.

tinyasr and its models are GPL-3.0-or-later, so this repository is public under the same licence.

## The button on the phone remote

Hold and speak = a command. Tap = follow the sermon: the microphone stays on until the next tap and offers every
passage named (`VoiceMatch.findVerses`). A new passage or song reaches the screen only by a touch. While listening,
a passage or song already on the screen turns by itself when its end (or the next part's start) is heard
(`VoiceMatch.readingStep`); a press on ‹ › wins and the voice waits.
A whole phrase on its own is a command (`VoiceMatch.command`): next or previous verse, once more, from the start,
chorus, stop, next or previous song, «відкрий пісню 25» or a title. The same words inside a sentence, or words of the
open verse or song, are not. A held microphone also takes the bare words («далі», «назад»).
The card's switches are kept on the phone: turning for the Bible and for songs, «Авто» (all on or off), phrases, and
«Вірші самі»: which named passages go up without a tap: those opened («відкрийте …», or the reference alone; the default), every one named, or none.
While the sermon is followed, what is said is also kept as text on the phone (`localStorage`, the last four), with the
passages named; «Зупинити» offers to copy it, save a file or delete it. Nothing said in prayer or silence marked on the
screen is written down.
«Субтитри» (off at every start) picks where the words being heard go: the hall screen (a strip under the page,
`{cmd:'sub'}`), this phone, both, or nowhere. With the phone only, nothing is sent. The screen keeps them nowhere and
drops them after 7 s of silence; prayer and silence hide them in both places.
«Субтитри в застосунку» appears only on a remote opened from Church UA (`window.__remote.captions` holds the caption
key). «Так» sends the current line to `churches.tools/api/public/v1/captions`, at most once in 2 s; «Пауза» stops it in
one tap. Nothing is sent while the screen says hush or in prayer, and words heard while not sending are never queued.
When the server answers `sent:false`, the phone only asks (`op: check`) until it takes words again.

When the screen's state has `mics: 1`, the phone tells it that it can listen (`{cmd:'mic', p, on, wait}`, every 20 s
while visible or listening). «Слухати» on the TV arrives as `state.mic = {ask, on, to}`: each `ask` is acted on once;
where the browser needs a tap first, the phone shows one «Слухати» button. It never starts without an ask.

`remote.html` loads `voice/voice.js` only over https (the Android app does not carry `voice/`: its Wi-Fi remote is
plain http). `publish-web.sh` copies the scripts to Church UA `/ekran/voice/`. The model (37 MB, not committed) is
published to GitHub Pages by `.github/workflows/voice-model.yml`, checked against `model.sha256`; the phone downloads
it on the first press of the microphone and keeps it. Before a web release, check that
https://alexjnapster.github.io/church-ua-ekran/model/vad.bin answers.

Tests: `node voice/match.test.js`; with the model (`voice/fetch-model.sh`), `node voice/remote-voice-check.js` and
`node voice/undo-check.js` (the real screen page: what a tap shows and that «Повернути» puts it back).

«Точніше» (off at first): a wider search that leans towards the words on the screen and the next ones. Slower.
`node tools/voice-score.js` measures how well a recording is heard (see its header; recordings are never committed).
