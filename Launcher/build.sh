#!/usr/bin/env bash
# Gera Lyzard.exe (app da bandeja) e Lyzard-Setup.exe (instalador com Node.js embutido).
# Requisitos: Go 1.21+, npm (para baixar o node.exe), zip, e o gerador de recursos "rsrc"
#   (github.com/akavel/rsrc — RSRC=/caminho/rsrc ./build.sh).
set -euo pipefail
cd "$(dirname "$0")"
LAUNCHER="$PWD"
ROOT="$(cd .. && pwd)"
NODE_VERSION="${NODE_VERSION:-22.23.5}"
RSRC="${RSRC:-rsrc}"
VERSION="$(node -p "require('$ROOT/Server/package.json').version")"
OUT="$LAUNCHER/dist"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$OUT"

echo "› Ícone e manifesto"
"$RSRC" -arch amd64 -ico lyzard.ico -manifest app.manifest -o cmd/lyzard/rsrc_windows_amd64.syso
"$RSRC" -arch amd64 -ico lyzard.ico -manifest app.manifest -o cmd/setup/rsrc_windows_amd64.syso

echo "› Lyzard.exe"
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 GOFLAGS=-mod=mod GOPROXY=off \
  go build -trimpath -ldflags "-s -w -H windowsgui" -o "$OUT/Lyzard.exe" ./cmd/lyzard

echo "› Node.js $NODE_VERSION para Windows"
NODE_CACHE="$LAUNCHER/.cache/node-$NODE_VERSION.exe"
if [ ! -f "$NODE_CACHE" ]; then
  mkdir -p "$LAUNCHER/.cache"; T="$(mktemp -d)"
  (cd "$T" && npm pack "node-win-x64@$NODE_VERSION" --silent >/dev/null && tar xzf node-win-x64-*.tgz)
  cp "$T/package/bin/node.exe" "$NODE_CACHE"; rm -rf "$T"
fi

echo "› Montando o pacote"
P="$STAGE/pkg"; mkdir -p "$P"
tar -C "$ROOT" --anchored \
  --exclude=./Launcher --exclude=./build --exclude=./runtime --exclude='*.lyzard-bak' \
  --exclude=./Server/test --exclude=./Server/data --exclude=./Server/logs --exclude=./Server/.env \
  --exclude=./Server/legacy-stubs --exclude=./Testar-Sistema.bat --exclude=./Limpar-Arquivos-Antigos.bat --exclude=./Branding/Transitions/stinger-personalizado.webm \
  -cf - . | tar -C "$P" -xf -
mkdir -p "$P/runtime"; cp "$NODE_CACHE" "$P/runtime/node.exe"
cp "$OUT/Lyzard.exe" "$P/Lyzard.exe"
[ -d "$P/Server/node_modules" ] || { echo "Server/node_modules não existe: rode npm ci --omit=dev em Server"; exit 1; }
(cd "$P" && rm -f "$LAUNCHER/cmd/setup/payload.zip" && zip -qr -9 "$LAUNCHER/cmd/setup/payload.zip" .)
echo "$VERSION" > cmd/setup/version.txt

echo "› Lyzard-Setup.exe"
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 GOFLAGS=-mod=mod GOPROXY=off \
  go build -trimpath -ldflags "-s -w -H windowsgui" -o "$OUT/Lyzard-Setup.exe" ./cmd/setup
rm -f cmd/setup/payload.zip
ls -lh "$OUT"
