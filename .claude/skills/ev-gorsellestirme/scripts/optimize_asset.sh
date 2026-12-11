#!/usr/bin/env bash
# Kullanım: optimize_asset.sh girdi.glb cikti.glb [doku_boyutu=1024]
set -euo pipefail
IN="${1:?girdi.glb gerekli}"
OUT="${2:?cikti.glb gerekli}"
SIZE="${3:-1024}"

npx -y @gltf-transform/cli optimize "$IN" "$OUT" \
  --compress meshopt \
  --texture-compress ktx2 \
  --texture-size "$SIZE"

echo "Optimize edildi: $OUT ($(du -h "$OUT" | cut -f1))"
