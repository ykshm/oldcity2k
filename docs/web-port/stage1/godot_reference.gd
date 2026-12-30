extends SceneTree
## Writes the reference images of stage 1 with the Godot painter.
##
## godot --headless --path <tree>/game --script <this file> -- <graphics folder> <city file> <output folder>
##
## city-<view>.rgba: `IsometricImageRender.create_image` of each graphics size.
## sprites.bin: the loaded sprites, as `render_city --sprites` writes them.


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
	var file := FileAccess.open(output.path_join("sprites.bin"), FileAccess.WRITE)

	for id in 1500:
		var archive := pack.large_sprites if id >= 1000 else pack.small_medium_sprites

		if not archive.entries_by_id.has(id):
			continue

		var entry := archive.entries_by_id[id]
		var art := archive.high_resolution[id]
		file.store_32(id)
		file.store_32(entry.width)
		file.store_32(entry.height)
		file.store_buffer(entry.decode_indices().pixels.to_byte_array())
		file.store_32(art.image.get_width())
		file.store_32(art.image.get_height())
		file.store_32(art.height)
		file.store_buffer(art.image.get_data())

	file.close()

	for view in 3:
		var sprites := pack.large_sprites if view == 2 else pack.small_medium_sprites
		var started := Time.get_ticks_msec()
		# still tile sprites with special overlays, no moving objects, an opaque
		# background, and one output pixel for each view pixel
		var result := IsometricImageRender.create_image(city, pack.palette, sprites, view, 0, false, false, true, true,
			Callable(), Vector2i.ZERO, 1)

		if not result.ok:
			_stop("view %d: %s" % [view, result.error])
			return

		var pixels := FileAccess.open(output.path_join("city-%d.rgba" % view), FileAccess.WRITE)
		pixels.store_buffer(result.image.get_data())
		pixels.close()
		print("view %d: %s, %d ms" % [view, result.image.get_size(), Time.get_ticks_msec() - started])

	quit()


func _stop(message: String) -> void:
	printerr(message)
	quit(1)
