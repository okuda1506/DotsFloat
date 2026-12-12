#!/bin/bash
# One-time local build. Open the disk image so Finder handles installation.
set -eu
cd "$(dirname "$0")"
if [[ "$(uname -s)" != Darwin || "$(uname -m)" != arm64 ]]; then
  echo 'Apple Silicon Mac で実行してください。' >&2
  exit 1
fi
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
if ! command -v npm >/dev/null || ! command -v node >/dev/null; then
  echo 'Node.js 24 LTS と npm をインストールし、もう一度実行してください。' >&2
  exit 1
fi
npm ci --no-fund
npm run package:mac
echo 'DotsFloat.app を「アプリケーション」にコピーし、コピー先から Dock へドラッグしてください。'
open release/DotsFloat-arm64.dmg
