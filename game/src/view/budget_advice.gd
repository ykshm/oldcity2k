class_name BudgetAdvice
extends RefCounted


@warning_ignore_start("integer_division")

const Tiles = preload("res://src/tools/shared/building_tile_ids.gd")
# The original text was removed in this derived repository.
const ADVICE: Array[String] = [
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
	"",
]


# a saved tile count of any power plant. A 128-tile map reads the signed low word
static func _has_power_plant(city: CityState) -> bool:
	var doc := city.document

	for tile in range(BuildingTileIds.HYDRO_POWER_1, BuildingTileIds.COAL_POWER + 1):
		var count := doc.misc_i32(Sc2MiscLayout.TILE_COUNTS + tile * 4)

		if (count if doc.is_extended() else _signed_word(count)) > 0:
			return true

	return false


static func select(city: CityState, report: BudgetReport, advisor: int, random: SimRandom, power_usage: int) -> int:
	var doc := city.document
	var population := doc.misc_u32(Sc2MiscLayout.NORMAL_POPULATION)
	var flags := doc.misc_u32(Sc2MiscLayout.ORDINANCES)
	var demand := PackedInt32Array()

	for index in 3:
		demand.append(_signed_word(doc.misc_i32(Sc2MiscLayout.DEMAND + index * 4)))

	var crime := _graph(city, 7)
	var choice := 0

	match advisor:
		0:
			var total := demand[0] + demand[1] + demand[2]
			if total < -666:
				choice = 11
			elif (city.funds() & 0xffffffff) < population:
				choice = 12 if total >= 667 else 13
		1:
			if not flags & OrdinanceIds.POLLUTION_CONTROLS_MASK and _graph(city, 5) > 30:
				choice = 14
			elif not flags & OrdinanceIds.ENERGY_CONSERVATION_MASK and power_usage > 98:
				# a city without power generation reports full use. As sc2kfix
				# does, it gets no advice to conserve power that it does not have
				if _has_power_plant(city):
					choice = 15
			elif crime > 30:
				if not flags & OrdinanceIds.NEIGHBORHOOD_WATCH_MASK:
					choice = 16
				elif not flags & OrdinanceIds.ANTI_DRUG_MASK:
					choice = 17
				elif flags & 4:
					choice = 18
			elif flags & 2 and demand[0] < -666:
				choice = 19
			elif flags & 1 and demand[1] < -666:
				choice = 20
		2:
			var denominator := (doc.misc_u32(Sc2MiscLayout.CITY_VALUE) + 1) & 0xffffffff
			var credit := _signed_word(((doc.misc_u32(Sc2MiscLayout.BONDS) * 25000) & 0xffffffff) / maxi(denominator, 1))
			if city.funds() < -1000:
				choice = 1
			elif city.funds() < 0:
				choice = 4
			elif credit + _signed_word(doc.misc_u32(Sc2MiscLayout.NATIONAL_FEDERAL_RATE)) + 1 < 4:
				choice = 2
			elif report.estimated_raw[4] > BudgetReport.budget_integer(report.estimated_raw[0] + report.estimated_raw[1]
					+ report.estimated_raw[2], doc.is_extended()):
				choice = 3
		3:
			choice = 5
			if crime > 40:
				choice = 7
			elif crime > 30 and not flags & OrdinanceIds.NEIGHBORHOOD_WATCH_MASK:
				choice = 16
			elif crime > 19:
				choice = 6
		4, 5:
			var health := advisor == 5
			var tiles := _signed_word(doc.misc_u32(Sc2MiscLayout.TILE_COUNTS + (Tiles.HOSPITAL if health else Tiles.FIRE_STATION) * 4))
			var capacity := BudgetReport.wrap_i32((tiles * (250 if health else 150) / 9) * report.funding[7 if health else 6]) & 0xffffffff
			var comfortable := (BudgetReport.wrap_i32(capacity * 2) / 3) & 0xffffffff
			if capacity < population:
				choice = 22 if health else 10
			elif population < comfortable:
				choice = 21 if health else 8
			elif not health:
				choice = 9
			else:
				var selected := random.next_u15() % 3
				choice = 26 if flags & [
					OrdinanceIds.PUBLIC_SMOKING_BAN_MASK,
					OrdinanceIds.CPR_TRAINING_MASK,
					OrdinanceIds.FREE_CLINICS_MASK,
				][selected] else 23 + selected
		6:
			var schools := _signed_word(doc.misc_u32(Sc2MiscLayout.TILE_COUNTS + Tiles.SCHOOL * 4))
			var colleges := _signed_word(doc.misc_u32(Sc2MiscLayout.TILE_COUNTS + Tiles.COLLEGE * 4))
			var school_capacity := BudgetReport.wrap_i32((schools * 15 / 9) * report.funding[8]) & 0xffffffff
			var college_capacity := BudgetReport.wrap_i32((colleges * 50 / 16) * report.funding[9]) & 0xffffffff
			if school_capacity < ((doc.misc_u32(Sc2MiscLayout.POPULATION_TABLE + 12)
					+ doc.misc_u32(Sc2MiscLayout.POPULATION_TABLE + 24)) & 0xffffffff):
				choice = 28
			elif college_capacity < doc.misc_u32(Sc2MiscLayout.POPULATION_TABLE + 36):
				choice = 29
			else:
				choice = 27
		7:
			var count := 0
			var funding := 0
			for id in range(10, 16):
				count = (count + report.current[id]) & 0xffffffff
				funding = BudgetReport.wrap_i32(funding + report.funding[id])
			if funding < 600:
				choice = 30
			elif count < population / 100:
				choice = 31
			elif count > population / 10:
				choice = 32

	return choice


static func _graph(city: CityState, id: int) -> int:
	var series := city.graph_series(id)
	return BudgetReport.wrap_i32(series.year[0]) if series != null else 0


static func _signed_word(value: int) -> int:
	var low := value & 0xffff
	return low - 0x10000 if low & 0x8000 else low
