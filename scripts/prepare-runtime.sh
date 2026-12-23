#!/bin/bash
# Run on the target Mac. Never installs a package in the user's Node or Python environment.
set -euo pipefail
cd "$(dirname "$0")/.."
out="$PWD/.data/release-runtime"
test ! -e "$out" || { echo "Move the previous .data/release-runtime aside before rebuilding." >&2; exit 1; }
mkdir -p "$out/node" "$out/tools"
case "$(uname -m)" in
  arm64) arch=arm64; python_arch=aarch64 ;;
  x86_64) arch=x64; python_arch=x86_64 ;;
  *) exit 1 ;;
esac
(
  cd "$out/node"
  package="$(npm pack "node-bin-darwin-$arch@24.24.0" --silent)"
  tar -xf "$package" --strip-components 1
  rm "$package"
)
uv python install --install-dir "$out/cpython" --no-bin 3.12.16
mv "$out/cpython/cpython-3.12.16-macos-$python_arch-none" "$out/python"
uv pip install --python "$out/python/bin/python3" --break-system-packages -r requirements.txt
npm install --prefix "$out/tools" --save-exact --no-audit --no-fund --ignore-scripts @earendil-works/pi-coding-agent@latest pi-subagents@latest @quintinshaw/pi-dynamic-workflows@latest pi-claude-bridge@latest npm@11
