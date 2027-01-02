#!/bin/bash
# Repeats the checks of the terrain editor, the hidden parts and the connections.
# Refer to ../stage6-rust.md. Usage: run_checks_c.sh <output folder>. It needs the
# release build of sc2k_web and web/dist. With GODOT, the program, and UPSTREAM, a
# tree of the upstream game that was opened in Godot once, it also compares the
# hidden parts and the connections with the Godot version.
set -eo pipefail
D=$(cd "$(dirname "$0")" && pwd)
R=$(cd "$D/../../.." && pwd)
B=$R/native/target/release
G=$R/packs/standalone-graphics/graphics
CITY=$R/game/tests/fixtures/cities/generated-128.SC2
O=$(mkdir -p "$1" && cd "$1" && pwd)

(cd "$R/native" && cargo test --release --locked -p sc2k_web --test landscape --test filter) | grep "^test "

# funds for the connections
"$B/turn_city" "$CITY" "$O/start.sc2"

for part in land hide; do
  "$B/land_city" "$G" "$O/start.sc2" "$D/$part.txt" "$O/$part.sc2" > "$O/$part.log"
done

node "$D/check_land.cjs" "$O/start.sc2" "$D/land.txt" "$O/land.log" "$O/land.sc2"
node "$D/check_land.cjs" "$O/start.sc2" "$D/hide.txt" "$O/hide.log" "$O/hide.sc2" --time | tee "$O/timing.txt"

if [ -n "$GODOT" ] && [ -n "$UPSTREAM" ]; then
  # sc2k_web changes the colors of the mark without electricity (../nopower.md), so Godot
  # reads a copy of the pack in which that sprite, and no other file, has the same colors
  rm -rf "$O/graphics"
  cp -r "$G" "$O/graphics"
  python3 "$D/../nopower/mark_art.py" "$O/graphics" 1
  (diff -rq "$G" "$O/graphics" || true) | awk '!/\/(masters\/1386|animation\/1386\/[0-7])\.png differ$/ { print; bad = 1 } END { exit bad || NR != 9 }'

  # the end of hide.txt has connections; the test city has no turn
  for city in "$CITY" "$O/hide.sc2"; do
    name=$(basename "$city" | cut -d. -f1)
    rm -rf "$O/godot-$name" "$O/native-$name"
    mkdir "$O/godot-$name" "$O/native-$name"
    parts=(0 1 2 4 8 16 17 6 31)
    "$GODOT" --headless --path "$UPSTREAM/game" --script "$D/godot_hidden.gd" -- "$O/graphics" "$city" "$O/godot-$name" "${parts[@]}" > "$O/godot-$name.log" 2>&1
    "$B/land_city" --hide "$G" "$city" "$O/native-$name" "${parts[@]}"
    "$B/land_city" --connections "$city" > "$O/native-$name/connections.txt"
    diff -rq "$O/godot-$name" "$O/native-$name"
    echo "$name: $(ls "$O/godot-$name"/*.rgba | wc -l) pictures and $(wc -l < "$O/godot-$name/connections.txt") connections are as those of Godot"
    rm -rf "$O/godot-$name" "$O/native-$name"
  done
fi
