#!/bin/sh
# The speech engine and model (37 MB, GPL-3.0-or-later, https://github.com/dkaraush/tinyasr), not kept in git.
set -e
cd "$(dirname "$0")" && mkdir -p model && cd model
get() { curl -fsSL -o "$1" "https://dkaraush.github.io/tinyasr/$2"; }
get tinyasr.wasm web/tinyasr.wasm
get tinyasr-relaxed.wasm web/tinyasr-relaxed.wasm
get model.bin models/en-ru-uk.tzf.gz
get vad.bin models/silero_vad.onnx.gz
