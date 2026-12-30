#!/bin/bash
# Repeats the checks of the info sheet, the questions, the news and the
# disasters of stage 4b. Refer to ../stage4.md.
# Usage: run_checks_c.sh <output folder> [quick]. It needs the release build of
# sc2k_web and web/dist. With quick it does not measure the frames.
set -eo pipefail
D=$(cd "$(dirname "$0")" && pwd)
R=$(cd "$D/../../.." && pwd)
O=$(mkdir -p "$1" && cd "$1" && pwd)

"$R/native/target/release/manage_city" prepare "$R/game/tests/fixtures/cities/generated-128.SC2" "$O/start.sc2"
node "$D/check_info.cjs" "$R/web/dist" "$O/page" "$O/start.sc2" $2
