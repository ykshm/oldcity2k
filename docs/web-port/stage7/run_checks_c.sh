#!/bin/bash
# Repeats the checks of the boards that explain the ordinances. Refer to ../stage7-ordinances.md.
# Usage: run_checks_c.sh <output folder>. It needs web/dist.
set -eo pipefail
D=$(cd "$(dirname "$0")" && pwd)
R=$(cd "$D/../../.." && pwd)
O=$(mkdir -p "$1" && cd "$1" && pwd)

node "$D/check_ordinances.cjs" "$R/web/dist" "$O" "$D/../stage7-ordinances.md"
