#!/usr/bin/env bash
# 一条命令：Rust/WASM 物理核心 → 单文件试玩 HTML → 签名 APK
set -euo pipefail
cd "$(dirname "$0")"

APP=particle-life
VERSION=1.0
KS=particle-life.keystore
KS_ALIAS=particlelife
KS_PASS=particlelife2026

SDK=${ANDROID_SDK:-/usr/lib/android-sdk}
AJAR=$SDK/platforms/android-23/android.jar
BT=$SDK/build-tools/29.0.3
OUT=build

# 1) Rust -> wasm -> web/wasm.js（base64）
bash tools/build_wasm.sh

# 2) 单文件试玩版（和 APK 同一份源码）
python3 tools/singlefile.py web/index.html dist/trial.html

# 3) 网页资源进 assets
rm -rf "$OUT" assets
mkdir -p "$OUT/classes" "$OUT/dex" assets/www
cp dist/trial.html assets/www/index.html

# 4) 编译壳 Activity
javac -source 8 -target 8 -bootclasspath "$AJAR" \
  -d "$OUT/classes" $(find android/src -name '*.java') 2>&1 | grep -v "bootstrap class path" || true

# 5) class -> dex（Debian 的 build-tools 没有 d8，用 R8 的 jar）
java -cp r8.jar com.android.tools.r8.D8 --lib "$AJAR" --min-api 21 \
  --output "$OUT/dex" $(find "$OUT/classes" -name '*.class')

# 6) 资源 + assets 打包
"$BT/aapt" package -f -M android/AndroidManifest.xml -S android/res -A assets \
  -I "$AJAR" --min-sdk-version 21 --target-sdk-version 33 -F "$OUT/base.apk"

# 7) 追加 classes.dex
python3 - <<'PY'
import zipfile, shutil
shutil.copyfile('build/base.apk', 'build/unsigned.apk')
with zipfile.ZipFile('build/unsigned.apk', 'a', zipfile.ZIP_DEFLATED) as z:
    z.write('build/dex/classes.dex', 'classes.dex')
PY

# 8) 对齐 -> 签名
"$BT/zipalign" -f -p 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"

if [ ! -f "$KS" ]; then
  keytool -genkeypair -keystore "$KS" -alias "$KS_ALIAS" -keyalg RSA -keysize 2048 \
    -validity 10000 -storepass "$KS_PASS" -keypass "$KS_PASS" \
    -dname "CN=ParticleLife, O=DSH, C=CN" >/dev/null 2>&1
fi

apksigner sign --ks "$KS" --ks-key-alias "$KS_ALIAS" \
  --ks-pass pass:"$KS_PASS" --key-pass pass:"$KS_PASS" \
  --v1-signing-enabled true --v2-signing-enabled true \
  --out "$OUT/$APP-$VERSION.apk" "$OUT/aligned.apk"

# 9) 验证
apksigner verify --verbose "$OUT/$APP-$VERSION.apk" | head -6
"$BT/aapt" dump badging "$OUT/$APP-$VERSION.apk" | head -5
python3 - <<'PY'
import zipfile
z = zipfile.ZipFile('build/particle-life-1.0.apk')
names = z.namelist()
need = ['AndroidManifest.xml', 'classes.dex', 'assets/www/index.html']
for n in need:
    assert n in names, n
assert any(n.startswith('res/mipmap') and n.endswith('ic_launcher.png') for n in names), '缺少图标'
html = z.read('assets/www/index.html').decode('utf-8')
assert 'WASM_B64' in html and '随机分布' in html and '随机力表' in html
print('assets/www/index.html bytes:', len(html.encode('utf-8')), '| wasm embedded:', 'WASM_B64' in html)
print('OK:', names[:8], '...')
PY
ls -la "$OUT/$APP-$VERSION.apk"
