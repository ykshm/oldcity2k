#!/bin/bash
# The build command of Cloudflare Pages: makes web/dist on a machine that may
# have no Rust. Refer to docs/web-port/stage2.md.
set -euo pipefail

WEB=$(cd "$(dirname "$0")" && pwd)
NATIVE=$(dirname "$WEB")/native
TARGET=wasm32-unknown-unknown
HOST=x86_64-unknown-linux-gnu
RUSTUP=https://static.rust-lang.org/rustup/dist/$HOST/rustup-init
CHANNEL=$(sed -n 's/^channel = "\(.*\)"$/\1/p' "$NATIVE/rust-toolchain.toml")

if ! command -v cargo > /dev/null; then
  echo "Installing Rust $CHANNEL"
  FOLDER=$(mktemp -d)
  curl --proto '=https' --tlsv1.2 -fsSL --retry 3 -o "$FOLDER/rustup-init" "$RUSTUP"
  curl --proto '=https' --tlsv1.2 -fsSL --retry 3 -o "$FOLDER/sum" "$RUSTUP.sha256"
  echo "$(cut -d ' ' -f 1 "$FOLDER/sum")  $FOLDER/rustup-init" | sha256sum --check --quiet
  chmod +x "$FOLDER/rustup-init"
  "$FOLDER/rustup-init" -y --no-modify-path --profile minimal --default-toolchain "$CHANNEL" --target "$TARGET"
  rm -r "$FOLDER"
  export PATH="${CARGO_HOME:-$HOME/.cargo}/bin:$PATH"
elif command -v rustup > /dev/null; then
  rustup toolchain install "$CHANNEL" --profile minimal --target "$TARGET"
fi

cd "$NATIVE"
cargo --version
cd "$WEB"
npm ci
npm run build
du -h "$WEB"/dist/* | sort -h | tail -3
