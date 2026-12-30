class_name ButtonHelp
extends RefCounted
## The help that a Shift-click on a toolbar button or the status bar shows.
## The original text was removed in this derived repository.

const STATUS_BAR := "Status Bar"
const DEMAND_INDICATOR := "Zone Demand"
# the topic of each toolbar group, in CityToolIds.Group order
const GROUP_TOPICS: Array[String] = [
	"Bulldozer", "Landscape", "Dispatch", "Power", "Water", "City Bonus",
	"Roads", "Rail", "Ports", "Residential Zoning", "Commercial Zoning", "Industrial Zoning",
	"Education Zones", "Health and Safety Zones", "Recreation Zones", "Place Sign", "Query Tool", "Center Display",
]
# the landscape editor uses the Terrain toolbar topics
const EDITOR_TOPICS: Dictionary[Vector2i, String] = {
	Vector2i(CityToolIds.Group.BULLDOZER, CityToolIds.Bulldozer.RAISE): "Raise Terrain",
	Vector2i(CityToolIds.Group.BULLDOZER, CityToolIds.Bulldozer.LOWER): "Lower Terrain",
	Vector2i(CityToolIds.Group.BULLDOZER, CityToolIds.Bulldozer.STRETCH): "Stretch Terrain",
	Vector2i(CityToolIds.Group.BULLDOZER, CityToolIds.Bulldozer.LEVEL): "Level Terrain",
	Vector2i(CityToolIds.Group.BULLDOZER, CityToolIds.Bulldozer.RAISE_SEA): "Raise Sea Level",
	Vector2i(CityToolIds.Group.BULLDOZER, CityToolIds.Bulldozer.LOWER_SEA): "Lower Sea Level",
	Vector2i(CityToolIds.Group.LANDSCAPE, CityToolIds.Landscape.WATER): "Place Water",
	Vector2i(CityToolIds.Group.LANDSCAPE, CityToolIds.Landscape.STREAM): "Place Stream",
	Vector2i(CityToolIds.Group.LANDSCAPE, CityToolIds.Landscape.TREES): "Place Tree",
	Vector2i(CityToolIds.Group.LANDSCAPE, CityToolIds.Landscape.FOREST): "Place Forest",
}
const TOPICS: Dictionary[String, Array] = {}


static func group_topic(group: int) -> String:
	return GROUP_TOPICS[group] if group >= 0 and group < GROUP_TOPICS.size() else ""


# the topic of a tool button. the landscape editor has its own terrain tools
static func tool_topic(group: int, subtool: int, landscape_editor: bool) -> String:
	if landscape_editor:
		return EDITOR_TOPICS.get(Vector2i(group, subtool), group_topic(group))

	return group_topic(group)


# the text of a topic, or "" for an unknown topic
static func text(topic: String) -> String:
	return "\n\n".join(PackedStringArray(TOPICS.get(topic, [])))
