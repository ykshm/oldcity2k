class_name LocalizedNewspaperText
extends RefCounted
## Localized newspaper prose. The imported grammar still determines every saved
## substitution; translated grammar is used only to draw the text.

const Original = preload("res://src/simulation/reports/newspaper_text.gd")
static var PUBLISHED_SEED_OFFSETS: PackedInt64Array = Original.PUBLISHED_SEED_OFFSETS
const TOKENS := {"argument": 36, "section": 43, "paragraph": 45, "city": 61, "team": 62, "mayor": 126}
const ARGUMENT_TOKENS := {"random_number": 37, "argument_table": 38, "random_table": 42,
	"saved_number": 60, "saved_table_second": 64, "shared_table": 91, "saved_table_first": 94}
const GERMAN_OEM := {196: 142, 214: 153, 220: 154, 228: 132, 246: 148, 252: 129}
const CITY_MARKER := "918273645001"
const MAYOR_MARKER := "918273645002"
const TEAM_MARKER := "918273645003"
static var _localized: Dictionary[String, DataUsaResource] = {}
static var _literal_markers: Dictionary[String, String] = {}


static func published_seed(session_seed: int, city_days: int, paper_index: int, story_slot: int) -> int:
	return Original.published_seed(session_seed, city_days, paper_index, story_slot)


static func has_data(data: DataUsaResource) -> bool:
	return _translated_data() != null or (data != null and data.is_valid())


static func render_story(data: DataUsaResource, record: NewsQueue.StoryRecord, seed: int,
	city: String, mayor: String, teams: PackedStringArray) -> NewspaperText.Result:
	return _render(data, record, seed, city, mayor, teams, false)


static func render_headline(data: DataUsaResource, record: NewsQueue.StoryRecord, seed: int,
	city: String, mayor: String, teams: PackedStringArray) -> NewspaperText.Result:
	return _render(data, record, seed, city, mayor, teams, true)


static func _render(data: DataUsaResource, record: NewsQueue.StoryRecord, seed: int,
	city: String, mayor: String, teams: PackedStringArray, headline_only: bool) -> NewspaperText.Result:
	var original := (Original.render_headline(data, record, seed, city, mayor, teams) if headline_only
		else Original.render_story(data, record, seed, city, mayor, teams))
	var localized := _translated_data()
	if localized == null or record == null:
		return original
	var team_names := PackedStringArray()
	for _team in teams:
		team_names.append(TEAM_MARKER)
	var translated := (Original.render_headline(localized, record, seed, CITY_MARKER, MAYOR_MARKER, team_names) if headline_only
		else Original.render_story(localized, record, seed, CITY_MARKER, MAYOR_MARKER, team_names))
	if not translated.ok:
		return original
	# Never copy the translated grammar's choices into the city's story records.
	if not original.ok:
		original.argument = record.argument
		original.auxiliary = record.auxiliary.duplicate()
	original.ok = true
	original.error = ""
	var team := teams[translated.argument] if translated.argument >= 0 and translated.argument < teams.size() else ""
	original.headline = _restore_literals(translated.headline, city, mayor, team)
	original.article = _restore_literals(translated.article, city, mayor, team)
	return original


static func _restore_literals(value: String, city: String, mayor: String, team: String) -> String:
	for marker: String in _literal_markers:
		value = value.replace(marker, _literal_markers[marker])
	return value.replace(CITY_MARKER, city).replace(MAYOR_MARKER, mayor).replace(TEAM_MARKER, team)


static func _translated_data() -> DataUsaResource:
	var locale := TranslationServer.get_locale()
	var language := locale if OriginalNewspaperTables.LANGUAGES.has(locale) else locale.get_slice("_", 0)
	var tables: Dictionary = TABLES if language == "de" else OriginalNewspaperTables.LANGUAGES.get(language, {})
	if tables.is_empty():
		return null
	if _localized.has(language):
		return _localized[language]
	var first := "SC2K newspaper phrase %d" % tables[0].x
	if TranslationServer.translate(first, "original") == first:
		return null
	var data := DataUsaResource.new()
	data.bases.resize(DataUsaResource.TABLE_ENTRY_COUNT)
	data.counts.resize(DataUsaResource.TABLE_ENTRY_COUNT)
	data.offsets.resize(DataUsaResource.PHRASE_COUNT)
	data.grammar.append(0)
	for table: int in tables:
		data.bases[table] = tables[table].x
		data.counts[table] = tables[table].y
	for phrase in DataUsaResource.PHRASE_COUNT:
		var key := "SC2K newspaper phrase %d" % phrase
		var value := String(TranslationServer.translate(key, "original"))
		if value == key:
			continue
		var compiled := _compile(value)
		data.offsets[phrase] = data.grammar.size()
		data.grammar.append_array(compiled)
		data.grammar.append(0)
	_localized[language] = data
	return data


static func _compile(value: String) -> PackedByteArray:
	var bytes := PackedByteArray()
	var cursor := 0
	while cursor < value.length():
		if value.substr(cursor, 2) == "{{":
			var end := value.find("}}", cursor + 2)
			assert(end >= 0, "Unclosed newspaper substitution")
			var marker := value.substr(cursor + 2, end - cursor - 2)
			var kind := marker.get_slice(":", 0)
			if TOKENS.has(kind):
				bytes.append(TOKENS[kind])
			elif ARGUMENT_TOKENS.has(kind):
				bytes.append(ARGUMENT_TOKENS[kind])
				bytes.append(int(marker.get_slice(":", 1)))
			else:
				assert(kind == "phrase", "Unknown newspaper substitution")
				var phrase := int(marker.get_slice(":", 1))
				assert(phrase > 0 and phrase < 32 + Original.EXTENDED_TOKEN_BYTES.size())
				bytes.append(phrase if phrase < 32 else Original.EXTENDED_TOKEN_BYTES[phrase - 32])
			cursor = end + 2
		else:
			var code := value.unicode_at(cursor)
			if GERMAN_OEM.has(code):
				bytes.append(92)
				bytes.append(GERMAN_OEM[code])
			elif code >= 128:
				# The existing OEM renderer cannot represent every localized glyph.
				# ASCII markers let its formatting run before Unicode is restored.
				var marker := "909%03d909" % code
				_literal_markers[marker] = String.chr(code)
				bytes.append_array(marker.to_ascii_buffer())
			else:
				if code < 32 or code == 92 or code in TOKENS.values() or code in ARGUMENT_TOKENS.values():
					bytes.append(92)
				bytes.append(code)
			cursor += 1
	return bytes


# The original text was removed in this derived repository.
const TABLES := {}
