extends SceneTree
## Prints the land use that the scripts of the upstream game show for the city
## hall, in the form of `manage_city land`.
##
## godot --headless --path <tree>/game --script <this file> -- <city file> <output file>


func _initialize() -> void:
	var arguments := OS.get_cmdline_user_args()
	var city := CityState.from_document(Sc2File.load_path(arguments[0]))

	if city == null or not city.is_valid():
		push_error("city: cannot load")
		quit(1)
		return

	var land: Array = []

	for category in QueryActions.city_analysis(city).categories:
		land.append_array([category.acres, category.percent])

	FileAccess.open(arguments[1], FileAccess.WRITE).store_string("land %s\n" % " ".join(PackedStringArray(land.map(str))))
	quit()
