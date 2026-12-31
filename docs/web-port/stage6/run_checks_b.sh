#!/bin/bash
# Repeats the checks of the dust, smoke, launches, disasters and earthquake.
# Refer to ../stage6-effects.md.
# Usage: run_checks_b.sh <output folder> [measure]. It needs the release build of
# sc2k_web and web/dist. With measure it also measures the frames, about 8 minutes.
set -eo pipefail
D=$(cd "$(dirname "$0")" && pwd)
R=$(cd "$D/../../.." && pwd)
C=$R/game/tests/fixtures/cities/generated-128.SC2
B=$R/native/target/release
G=$R/packs/standalone-graphics/graphics
O=$(mkdir -p "$1" && cd "$1" && pwd)

echo "== against the painter of the game"
(cd "$R/native" && cargo test --release --locked -p sc2k_web --test effects) | grep "^test "

echo "== the same calls natively and in Chrome"
"$B/effects_city" traffic "$C" "$O/town.sc2"
read -r x y < <("$B/effects_city" launch "$C" "$O/launch.sc2")
"$B/effects_city" sea "$O/sea.sc2"
"$B/effects_city" shake 16 > "$O/shake.txt"
cp "$D/effects-town.txt" "$O/town.txt"
printf 'look %s %s\nplay 80 3\n' "$x" "$y" > "$O/launch.txt"
printf 'look 64 64\nplay 60 4\n' > "$O/sea.txt"
names=(town launch sea)

# the disasters of the menu
for disaster in 1 2 3 6 7 8 16 18; do
  name=disaster-$disaster
  names+=("$name")
  cp "$O/town.sc2" "$O/$name.sc2"
  cp "$O/town.sc2.state" "$O/$name.sc2.state"
  printf 'look 64 64\ndisaster %s 64 64\nplay 60 4\n' "$disaster" > "$O/$name.txt"
done

for name in "${names[@]}"; do
  "$B/effects_city" run "$G" "$O/$name.sc2" "$O/$name.txt" "$O/$name-end.sc2" > "$O/$name.log"
done

node "$D/check_effects_calls.cjs" "$O" "${names[@]}"

echo "== the page"
node "$D/check_effects.cjs" "$R/web/dist" "$O" "$x" "$y"
if [ "$2" = measure ]; then node "$D/check_effects.cjs" "$R/web/dist" "$O" "$x" "$y" measure | tee "$O/frames.txt"; fi
