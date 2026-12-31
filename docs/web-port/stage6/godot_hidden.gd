extends SceneTree
## Writes the pictures of a city with hidden parts, and its connections, with the Godot version.
##
## godot --headless --path <tree>/game --script <this file> -- <graphics folder> <city file> <output folder> <parts>...
##
## <parts>-<view>.rgba: `IsometricImageRender.create_image` of `CityViewFilter.surface_copy` for
## each sum of hidden parts, as `land_city --hide` writes them.
## connections.txt: `CityNeighbors.connection_sign_texts`, as `land_city --connections` prints them.

const LAYERS := ["buildings", "networks", "water", "trees", "zones"]


func _initialize() -> void:
	var arguments := OS.get_cmdline_user_args()
	var pack := GraphicsPack.load_root(arguments[0])

	if not pack.error.is_empty():
		_stop("graphics pack: " + pack.error)
		return

	var city := CityState.from_document(Sc2File.load_path(arguments[1]))

	if city == null or not city.is_valid():
		_stop("city: cannot load")
		return

	var output := arguments[2]
	_write_connections(city, output.path_join("connections.txt"))

	for text in arguments.slice(3):
		var visibility := {}

		for bit in LAYERS.size():
			visibility[LAYERS[bit]] = int(text) & (1 << bit) == 0

		var surface := CityViewFilter.surface_copy(city, CityViewFilter.normalized(visibility))

		for view in 3:
			var sprites := pack.large_sprites if view == 2 else pack.small_medium_sprites
			var result := IsometricImageRender.create_image(surface, pack.palette, sprites, view, 0, false, false, true, true,
				Callable(), Vector2i.ZERO, 1)

			if not result.ok:
				_stop("parts %s, view %d: %s" % [text, view, result.error])
				return

			var pixels := FileAccess.open(output.path_join("%s-%d.rgba" % [text, view]), FileAccess.WRITE)
			pixels.store_buffer(result.image.get_data())
			pixels.close()

	quit()


## The tile, the number of the name and the digit of each sign, in painter order.
func _write_connections(city: CityState, path: String) -> void:
	var texts := CityNeighbors.connection_sign_texts(city)
	var edge := city.map_size
	var tiles := texts.keys()
	tiles.sort_custom(func(a: int, b: int) -> bool:
		var first := (a / edge + a % edge) * edge + a % edge
		var second := (b / edge + b % edge) * edge + b % edge
		return first < second)
	var file := FileAccess.open(path, FileAccess.WRITE)

	for index: int in tiles:
		var text := texts[index]
		var digit := text.get_slice(" ", text.get_slice_count(" ") - 1)
		var label := text.left(text.length() - digit.length() - 1)
		var number := -1

		for slot in CityNeighbors.COUNT:
			if CityNeighbors.city_name(city, slot).left(CityNeighbors.SIGN_NAME_LENGTH) == label:
				number = CityNeighbors.name_index(city, slot)

		file.store_line("%d %d %d %s" % [index / edge, index % edge, number, digit])

	file.close()


func _stop(message: String) -> void:
	printerr(message)
	quit(1)
