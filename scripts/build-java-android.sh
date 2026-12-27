#!/usr/bin/env bash
# Builds the Java toolchain bundled in the Android APK (see src-tauri/android-java/README.md):
#   scripts/build-java-android.sh        → src-tauri/gen/android/app/src/main/assets/java/
# Needs: curl, a JDK 17+ (javac, jar) on PATH or JAVA_HOME, and the Android SDK
# (ANDROID_HOME) with build-tools 36.0.0 and a platform android.jar.
# Upstream jars are pinned by SHA-256; an up-to-date output is left alone.
set -euo pipefail

ECJ_VERSION=3.38.0
ECJ_SHA256=97c566b120009c203a2fc8b291f4a9adbc171cf1ccb70f06f6b4e1828c00ce8e
R8_VERSION=9.6.3
R8_SHA256=1b6a1ae2e088c7821256c71e1e5df7b0d0b1e4ed397bede779bfe116754895ac
BUILD_TOOLS=36.0.0
FORMAT=1 # bump when the layout or the stubs change

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/src-tauri/android-java"
OUT="$ROOT/src-tauri/gen/android/app/src/main/assets/java"
STAMP="ecj-$ECJ_VERSION+r8-$R8_VERSION+format-$FORMAT+$(cd "$SRC" && find compat stubs -name '*.java' -print0 | sort -z | xargs -0 cat | cksum | cut -d' ' -f1)"

if [ -f "$OUT/VERSION" ] && [ "$(cat "$OUT/VERSION")" = "$STAMP" ]; then
  echo "Java toolchain up to date ($STAMP)"
  exit 0
fi

SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
[ -n "$SDK" ] || { echo "ANDROID_HOME is not set" >&2; exit 1; }
D8="$SDK/build-tools/$BUILD_TOOLS/d8"
[ -x "$D8" ] || { echo "missing $D8 (sdkmanager \"build-tools;$BUILD_TOOLS\")" >&2; exit 1; }
PLATFORM_JAR="$SDK/platforms/android-36/android.jar"
[ -f "$PLATFORM_JAR" ] || PLATFORM_JAR="$(ls -d "$SDK"/platforms/android-*/android.jar 2>/dev/null | sort -V | tail -1)"
[ -f "$PLATFORM_JAR" ] || { echo "no platforms/*/android.jar in $SDK" >&2; exit 1; }
if [ -n "${JAVA_HOME:-}" ]; then PATH="$JAVA_HOME/bin:$PATH"; fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

sha256() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }

fetch() { # url sha dest
  curl -fsSL --retry 4 --retry-delay 3 -o "$3" "$1"
  local got; got="$(sha256 "$3")"
  [ "$got" = "$2" ] || { echo "checksum mismatch for $1: $got" >&2; exit 1; }
}

# Dex a jar for ART and keep its non-class resources (ECJ needs its .rsc/.properties).
dex_jar() { # in.jar out.jar [resource...]
  local in="$1" out="$2" res="$WORK/res-$(basename "$2")"
  shift 2
  "$D8" --release --min-api 26 --lib "$PLATFORM_JAR" --output "$out" "$in"
  mkdir -p "$res"
  if [ "$#" -gt 0 ]; then
    (cd "$res" && unzip -q "$in" "$@")
  else
    (cd "$res" && unzip -q "$in" -x '*.class' 'META-INF/*')
  fi
  if [ -n "$(ls -A "$res")" ]; then (cd "$res" && jar uf "$out" .); fi
}

echo "Downloading ECJ $ECJ_VERSION and R8 $R8_VERSION..."
fetch "https://repo1.maven.org/maven2/org/eclipse/jdt/ecj/$ECJ_VERSION/ecj-$ECJ_VERSION.jar" "$ECJ_SHA256" "$WORK/ecj.jar"
fetch "https://dl.google.com/android/maven2/com/android/tools/r8/$R8_VERSION/r8-$R8_VERSION.jar" "$R8_SHA256" "$WORK/r8.jar"

STAGE="$WORK/java"
mkdir -p "$STAGE" "$WORK/compat" "$WORK/stubs"

echo "Dexing ECJ and D8..."
dex_jar "$WORK/ecj.jar" "$STAGE/ecj.dex.jar"
# R8's 6.5 MB API database is only for R8 shrinking; D8 needs just its version file.
dex_jar "$WORK/r8.jar" "$STAGE/d8.dex.jar" r8-version.properties LICENSE

echo "Building compat and stubs..."
find "$SRC/compat" -name '*.java' -print0 | xargs -0 javac --release 8 -nowarn -d "$WORK/compat"
(cd "$WORK/compat" && jar cf "$WORK/compat.jar" .)
"$D8" --release --min-api 26 --output "$STAGE/compat.dex.jar" "$WORK/compat.jar"

(cd "$WORK/stubs" && unzip -q "$PLATFORM_JAR" 'java/*' 'javax/*')
find "$SRC/stubs" -name '*.java' -print0 | xargs -0 javac --patch-module "java.base=$SRC/stubs" -nowarn -d "$WORK/stubs"
(cd "$WORK/stubs" && jar cf "$STAGE/java-stubs.jar" java javax)

printf '%s' "$STAMP" > "$STAGE/VERSION"
rm -rf "$OUT"
mkdir -p "$(dirname "$OUT")"
mv "$STAGE" "$OUT"
du -sh "$OUT"/* | sed 's/^/  /'
echo "Java toolchain ready: $OUT ($STAMP)"
