#!/bin/bash
# Rebuilds src/vendor/fairy-stockfish from the official source plus no-threads.patch.
# Needs Docker and git. The same input always gives the same bytes: see engines/SHA256SUMS.
set -euo pipefail
COMMIT=4779441312a5ddfbee5e340ce46a6b95d23cd421
COMPILER=emscripten/emsdk@sha256:af45409f3199d88db4b1b03af0098532c8fb33a375ac257463eeb0a622870d06   # 3.1.74
here=$(cd "$(dirname "$0")" && pwd)
out=${1:-$here/../../src/vendor/fairy-stockfish}
mkdir -p "$out"
out=$(cd "$out" && pwd)

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git init -q "$work"
git -C "$work" fetch -q --depth 1 "${SOURCE:-https://github.com/fairy-stockfish/Fairy-Stockfish.git}" "$COMMIT"
git -C "$work" checkout -q FETCH_HEAD
git -C "$work" apply "$here/no-threads.patch"
# The engine prints its build date, so use the date of the source instead of today.
date=$(git -C "$work" log -1 --format=%ct)

docker run --rm -i -u "$(id -u):$(id -g)" -e HOME=/tmp -e SOURCE_DATE_EPOCH="$date" \
  -v "$work/src:/source:ro" -v "$here:/ours:ro" -v "$out:/out" "$COMPILER" bash -euo pipefail <<'BUILD'
export FLAGS="-std=c++17 -O3 -DNDEBUG -DNNUE_EMBEDDING_OFF -DIS_64BIT -DUSE_POPCNT -msimd128 -flto -fno-exceptions"
FILES="benchmark bitbase bitboard endgame evaluate main material misc movegen movepick pawns position psqt search
  thread timeman tt uci ucioption tune syzygy/tbprobe nnue/evaluate_nnue nnue/features/half_ka_v2
  nnue/features/half_ka_v2_variants partner parser piece variant xboard"
cp -r /source /tmp/build && cd /tmp/build
printf '%s\n' $FILES | xargs -P 4 -I{} sh -c 'em++ $FLAGS -c {}.cpp -o {}.o'
em++ $FLAGS $(for f in $FILES; do echo $f.o; done) -o /out/fairy-stockfish.js --pre-js /ours/worker.js \
  -sENVIRONMENT=web,worker,node -sFILESYSTEM=0 -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=64MB -sSTACK_SIZE=8MB \
  -sEXPORTED_RUNTIME_METHODS=ccall -sEXPORTED_FUNCTIONS=_main,_uci_command
BUILD
