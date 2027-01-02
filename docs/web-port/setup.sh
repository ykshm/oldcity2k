#!/bin/bash
# Web版を作って確かめるための道具を入れる。どこから実行してもよい。
# 要るもの: rustup、Node.js 22、apt(Debian か Ubuntu)。root で実行する。
# 入れるもの: libasound2-dev(ネイティブのビルドとテスト用)、
#             Rust のターゲット wasm32-unknown-unknown、web/ の npm の部品。
set -e
cd "$(dirname "$0")/../.."
export PATH="$HOME/.cargo/bin:$PATH"
apt-get update
apt-get install -y libasound2-dev
(cd native && rustup target add wasm32-unknown-unknown)
(cd web && npm ci)
