#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
(cd rust && cargo build --release --target wasm32-unknown-unknown)
WASM=rust/target/wasm32-unknown-unknown/release/particle_life_core.wasm
python3 - "$WASM" <<'PY'
import base64, sys, pathlib
wasm = pathlib.Path(sys.argv[1]).read_bytes()
enc = base64.b64encode(wasm).decode()
pathlib.Path('web/wasm.js').write_text('window.WASM_B64="' + enc + '";\n', encoding='utf-8')
print(f'wasm: {len(wasm)} bytes, base64: {len(enc)} chars')
PY
