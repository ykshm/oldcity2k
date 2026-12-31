#!/bin/bash
# Repeats the checks of the weather, the version of the page and the guard against a
# second press. Refer to ../stage7-small.md.
# Usage: run_checks_b.sh <output folder>. It needs the release build of sc2k_web and
# a web/dist that was built from the commit that is checked out.
set -eo pipefail
D=$(cd "$(dirname "$0")" && pwd)
R=$(cd "$D/../../.." && pwd)
O=$(mkdir -p "$1" && cd "$1" && pwd)

(cd "$R/native" && cargo test --release --locked -p sc2k_web --test weather -- --nocapture) > "$O/weather.txt"
grep "^test " "$O/weather.txt"
"$R/native/target/release/manage_city" prepare "$R/game/tests/fixtures/cities/generated-128.SC2" "$O/start.sc2"
node "$D/check_small.cjs" "$R/web/dist" "$O/page" "$O/start.sc2" "$O/weather.txt" "${CF_PAGES_COMMIT_SHA:-$(git -C "$R" rev-parse HEAD)}"
