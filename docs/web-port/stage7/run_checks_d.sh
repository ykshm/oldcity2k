#!/bin/bash
# Repeats the checks of the boards that explain the taxes of the industries. Refer to ../stage7-industries.md.
# Usage: run_checks_d.sh <output folder>. It needs web/dist.
set -eo pipefail
D=$(cd "$(dirname "$0")" && pwd)
R=$(cd "$D/../../.." && pwd)
O=$(mkdir -p "$1" && cd "$1" && pwd)

node "$D/check_industries.cjs" "$R/web/dist" "$O" "$D/../stage7-industries.md" "$R/native/core/sim/src/sim/growth/demand.rs"
