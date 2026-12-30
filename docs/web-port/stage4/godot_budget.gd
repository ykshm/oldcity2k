extends SceneTree
## Prints the budget and the statistics that the scripts of the upstream game
## calculate, in the form of `manage_city show`.
##
## godot --headless --path <tree>/game --script <this file> -- <city file> <output file> [<sixteen rates>]


func _initialize() -> void:
	var arguments := OS.get_cmdline_user_args()
	var city := CityState.from_document(Sc2File.load_path(arguments[0]))

	if city == null or not city.is_valid():
		push_error("city: cannot load")
		quit(1)
		return

	var lines := PackedStringArray()
	var rates := BudgetReport.Budget.funding_values(city)

	if arguments.size() > 2:
		for item in 16:
			if item not in [3, 4]:
				rates[item] = arguments[2 + item].to_int()

	var report := BudgetReport.capture(city, rates)
	var budget: Array = [
		int(city.document.misc_u32(Sc2MiscLayout.AUTO_BUDGET) != 0), int(report.year_end), report.actual_months, report.funds,
		report.ytd_cash, report.estimated_cash,
		BudgetReport.budget_integer(report.funds + (report.ytd_cash if report.year_end else report.estimated_cash), false),
	]
	var months: Array = []

	for item in 16:
		budget.append_array([report.current[item], rates[item], report.year_to_date[item], report.estimated[item]])

		for month in 12:
			months.append_array([report.history_costs[item][month], report.history_rates[item][month], report.history[item][month]])

	lines.append(_line("budget", budget))
	lines.append(_line("months", months))

	var ordinances := OrdinanceCommand.snapshot(city)
	var laws: Array = [ordinances.current_raw / 75, ordinances.year_to_date_amount, ordinances.estimated_amount]

	for law in 20:
		laws.append_array([ordinances.flags >> law & 1, ordinances.raw_costs[law] / 75])

	lines.append(_line("ordinances", laws))

	# the bank answers a copy, since the scripts store the city value in it
	var terms := BudgetReport.bond_terms(city)
	var interest := 0
	var bonds: Array = []

	for bond in terms.count:
		var rate := city.document.misc_u32(Sc2MiscLayout.BOND_RATES + bond * 4) & 0xffff
		interest += rate * 100
		bonds.append(rate)

	var refusals := {"confirmation_required": 0, "credit_denied": 1, "maximum_bonds": 2, "no_bonds": 3, "insufficient_funds": 4}
	var average := city.document.misc_i32(Sc2MiscLayout.BUDGETS + 4 * Sc2BudgetLayout.RECORD_SIZE + Sc2BudgetLayout.FUNDING) / 10000.0
	lines.append("bonds %d %s %s" % [terms.count, String.num(average, 4).trim_suffix(".0"), " ".join(PackedStringArray((
		[interest, terms.federal + 1, terms.credit, terms.city_value,
		refusals[BondCommand.issue(city).status], refusals[BondCommand.repay(city).status], 10000] + bonds).map(str)))])

	var graphs: Array = []

	for graph in 16:
		var series := city.graph_series(graph)
		graphs.append_array(Array(series.year) + Array(series.decade) + Array(series.century))

	lines.append(_line("graphs", graphs))

	var people := PopulationWindowControl.snapshot(city)
	var residents: Array = [
		people.total_population, city.document.misc_u32(Sc2MiscLayout.ARCOLOGY_POPULATION), people.workforce_percent,
		people.workforce_life_expectancy, people.workforce_education_quotient,
	]

	for cohort in people.cohorts:
		residents.append_array([cohort.population, cohort.life_expectancy, cohort.education_quotient])

	lines.append(_line("population", residents))

	var trades := IndustryWindowControl.snapshot(city)
	var industries: Array = [trades.industrial_tax]

	for industry in 11:
		industries.append_array([trades.ratios[industry], trades.tax_rates[industry], trades.demands[industry]])

	lines.append(_line("industries", industries))

	var nation := SimNationWindowControl.snapshot(city)
	var neighbors: Array = [nation.national_population]

	for slot in 4:
		var neighbor: SimNationWindowControl.Neighbor = nation.neighbors[slot]
		neighbors.append_array([slot - nation.compass & 3, neighbor.name_index, neighbor.population, neighbor.value])

	lines.append(_line("neighbors", neighbors))
	FileAccess.open(arguments[1], FileAccess.WRITE).store_string("\n".join(lines) + "\n")
	quit()


func _line(name: String, values: Array) -> String:
	return name + " " + " ".join(PackedStringArray(values.map(str)))
