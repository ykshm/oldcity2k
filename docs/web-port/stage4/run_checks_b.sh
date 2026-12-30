#!/bin/bash
# Repeats the checks of the Rust half of stage 4b. Refer to ../stage4.md.
# Usage: run_checks_b.sh <output folder>. It needs the release build of
# sc2k_web and web/dist. With GODOT, the program, and UPSTREAM, a tree of the
# upstream game that was opened in Godot once, it also compares the budget and
# the statistics with the scripts.
set -eo pipefail
D=$(cd "$(dirname "$0")" && pwd)
R=$(cd "$D/../../.." && pwd)
B=$R/native/target/release
CITY=$R/game/tests/fixtures/cities/generated-128.SC2
O=$(mkdir -p "$1" && cd "$1" && pwd)
RATES="3 4 5 0 0 60 70 80 90 100 50 40 30 20 10 0"

(cd "$R/native" && cargo test --release --locked -p sc2k_web --test management) | grep "^test "

"$B/manage_city" prepare "$CITY" "$O/start.sc2"
"$B/manage_city" run "$O/start.sc2" "$D/manage.txt" "$O/end.sc2" > "$O/manage.log"
node "$D/check_manage.cjs" "$O/start.sc2" "$D/manage.txt" "$O/manage.log" "$O/end.sc2" "$O/timing.txt"
"$B/manage_city" forecast "$CITY" 4 | tee "$O/forecast.txt"

if [ -n "$GODOT" ] && [ -n "$UPSTREAM" ]; then
  # one file in the middle of a year, one while the annual budget waits
  printf 'days 130\nrates %s\nset 0\nissue\nissue\nordinance 0 1\nordinance 12 1\ndays 60\n' "$RATES" > "$O/year.txt"
  (cat "$O/year.txt"; echo until_budget) > "$O/question.txt"

  for name in year question; do
    "$B/manage_city" run "$O/start.sc2" "$O/$name.txt" "$O/$name.sc2" > /dev/null
  done

  for city in "$CITY" "$O/start.sc2" "$O/year.sc2" "$O/question.sc2" "$O/end.sc2"; do
    for rates in "" "$RATES"; do
      # shellcheck disable=SC2086
      "$B/manage_city" show "$city" $rates > "$O/show.txt"
      rm -f "$O/godot.txt"
      # shellcheck disable=SC2086
      "$GODOT" --headless --path "$UPSTREAM/game" --script "$D/godot_budget.gd" -- "$city" "$O/godot.txt" $rates > "$O/godot.log" 2>&1
      cmp "$O/show.txt" "$O/godot.txt"
      echo "as Godot: $(basename "$city") $(cut -d' ' -f1-8 <<< "$(head -1 "$O/show.txt")")"
    done
  done
fi
