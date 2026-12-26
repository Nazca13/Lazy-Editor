#!/usr/bin/env bash
# Pack a prepared runtime folder into .tar.zst and print the manifest artifact
# entry (RUNTIME_SPEC.md §4-5). Example:
#   scripts/pack-runtime.sh ./java-21.0.5-slim java 21.0.5-slim darwin-x86_64 bin/java bin/javac
set -euo pipefail

if [ $# -lt 5 ]; then
  echo "usage: $0 <runtime-dir> <id> <version> <platform> <entryBinary> [compilerBinary]" >&2
  exit 1
fi
dir=$1 id=$2 version=$3 platform=$4 entry=$5 compiler=${6:-}

[ -f "$dir/$entry" ] || { echo "error: $dir/$entry not found" >&2; exit 1; }
[ -z "$compiler" ] || [ -f "$dir/$compiler" ] || { echo "error: $dir/$compiler not found" >&2; exit 1; }

out="$id-$version-$platform.tar.zst"
# COPYFILE_DISABLE stops macOS tar from adding ._* AppleDouble files.
COPYFILE_DISABLE=1 tar -C "$(dirname "$dir")" -cf - "$(basename "$dir")" | zstd -T0 -15 -q -o "$out" -f

sha=$(shasum -a 256 "$out" | cut -d' ' -f1)
archive=$(wc -c < "$out" | tr -d ' ')
installed=$(du -sk "$dir" | cut -f1)
compiler_line=""
[ -z "$compiler" ] || compiler_line=$(printf ',\n  "compilerBinary": "%s"' "$compiler")

cat <<JSON
"$platform": {
  "url": "https://github.com/Nazca13/lazy-editor-runtimes/releases/download/<tag>/$out",
  "sha256": "$sha",
  "archiveSizeBytes": $archive,
  "installedSizeBytes": $((installed * 1024)),
  "entryBinary": "$entry"$compiler_line
}
JSON
