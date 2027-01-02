extends SceneTree
## Draws the mark of the buildings without electricity with the shader of the
## Godot version, and prints its colors. Refer to ../nopower.md. It needs a screen:
##
## xvfb-run -a godot --rendering-driver opengl3 --path <tree>/game --script <this file> -- <graphics folder>

const SHADER := "res://src/view/map/palette_cycle.gdshader"


func _initialize() -> void:
	_run.call_deferred()


func _run() -> void:
	var pack := GraphicsPack.load_root(OS.get_cmdline_user_args()[0])
	var art: Variant = pack.large_sprites.high_resolution[1386]
	var size := Vector2i(32, 16)
	var image: Image = art.animation
	print("strip %s, %s frames, fps %s" % [image.get_size(), art.get("frames"), art.get("fps")])

	var viewport := SubViewport.new()
	viewport.size = size
	viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	root.add_child(viewport)
	var ground := ColorRect.new()
	ground.size = size
	ground.color = Color.WHITE
	viewport.add_child(ground)

	# as `artwork_quad` of native/core/render/src/region.rs writes the vertices
	var frames := image.get_height() / size.y
	var color := Color8(50, frames, size.y >> 8, size.y & 255)
	var mesh := Polygon2D.new()
	mesh.polygon = PackedVector2Array([Vector2.ZERO, Vector2(32, 0), Vector2(32, 16), Vector2(0, 16)])
	mesh.uv = mesh.polygon
	mesh.texture = ImageTexture.create_from_image(image)
	mesh.vertex_colors = PackedColorArray([color, color, color, color])
	var material := ShaderMaterial.new()
	material.shader = load(SHADER)
	mesh.material = material
	viewport.add_child(mesh)

	for frame in frames:
		material.set_shader_parameter("artwork_animation_seconds", (frame + 0.5) / 8.0)
		for wait in 3:
			await process_frame
		var shown := viewport.get_texture().get_image()
		var counts := {}
		for y in size.y:
			for x in size.x:
				var pixel := shown.get_pixel(x, y)
				if pixel != Color.WHITE:
					var key := "%d,%d,%d" % [pixel.r8, pixel.g8, pixel.b8]
					counts[key] = counts.get(key, 0) + 1
		print("frame %d: %s" % [frame, counts])

	quit()
