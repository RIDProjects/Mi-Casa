# R4 · Presupuesto y Metas (diseño A) + gasto real por categoría
Branch feat/mobile-rediseno-r4 (stacked on feat/registro-mercado-salida). No push/PR/deploy/prod migration until the user reviews.
Design: design/mobile-desde-cero/04-presupuesto.html and 06-metas.html (+ the 'Pro-Ledger' system). Web keeps its design.

## Specs
- S1: user chose "Aspecto + gasto real por categoría": mobile Presupuesto and Metas take the look of the design AND each budget category shows what was really spent against what was budgeted.
- S2 (design 04): header "Ingreso del mes 80.000 CUP · 49.550 gastados · 31.450 libres"; per category "8.100 de 7.500 · 108%" in red when over budget, normal otherwise ("Comida 18.600 de 24.000 78%", "Transporte 2.400 de 8.000 30%").
- S3 (design 06): "Ahorrado en total 45.000 de 120.000 CUP"; one card per goal with "Faltan 11.400 · jun 2027" and its percentage (62%, 35%, 80%); a "Nueva meta" action.
- S4 (rule proposed by the assistant, to confirm at review): real spend of a budget category = movements of tipo gasto whose category name equals the budget category name (case/trim-insensitive), local currency. The category named "Comida" also receives the month's market purchases (shopping list) and Salidas, because the shopping and outings budget lines live inside it. Movements whose category matches no budget category are reported as "sin categoría de presupuesto". Read-only, nothing stored.
- S5: no data is deleted or changed; web is not redesigned.

## Tasks
- [x] T1 backend (commit 2057602): SummaryService.getBudgetSpending + GET /summary/budget-spending?month=YYYY-MM, with tests. S1 S4. Route: inline (no worker: delegation infra broken). Risk: none (additive read endpoint).
- [x] T2 mobile (commit 982613a): types + service + Presupuesto screen (S2). S1 S2.
- [x] T3 mobile (commit 57ba178): Metas screen (S3). S3.
- T4 verify: backend/mobile tsc + jest, seed check with the demo data, rebuild web harness with --clear and verify the served bundle. No push.

## Log
L1 (user): "okok ya recorde puedes continuar" (after reviewing design/mobile-desde-cero) -> continue with R4.
L2 (user choice, verbatim option): "Aspecto + gasto real por categoría".
L3 (evidence): explorer subagent unavailable (duplicate gentle-pi extension "codemode" conflict); explored inline. BudgetService cannot depend on HouseholdExpensesService (circular: household depends on budget), so the aggregation lives in SummaryService, which already injects budget, transactions and household services. The client already computes the budgeted amount per category (categoryMonthlyTotal), so the endpoint only returns real spend.
L4 (evidence, T1): RED (suite did not compile: method missing) -> GREEN. SummaryService.getBudgetSpending(houseId, month) + GET /summary/budget-spending?month=AAAA-MM (current month by default, 400 on bad format, 403 without house). Tests: 8 service cases (name match ignoring case/spaces, income ignored, Comida also gets purchases+Salidas, unassigned bucket, no Comida category, no budget, 2-decimal rounding, bad month, no house) + controller route. backend tsc clean, jest 49 suites / 441 tests.
L5 (evidence, found by running T1 against the demo data): budgets created with default categories plus the demo ones had duplicate names (Comida x2, Transporte x2, Salud x2); my first version assigned each spend to EVERY same-name category, so Comida showed 34,670 twice and total 96,590 (inflated). RED test added (same-name categories), fix: the spend goes to the first category with that name only. backend jest 49 suites / 442 tests expected; summary suites 6/33 green. Local demo budgets: removed the empty duplicate categories (Comida, Salud, Transporte) in both test accounts. Real result (Cuba account, 2026-11): Comida 34,670, Transporte 3,300, Salud 3,000, Ocio 1,200, unassigned 13,450, total 55,620.
L6 (evidence, T2): BudgetScreen: with /summary/budget-spending data -> hero 'Ingreso del mes' + '<gastados> gastados · <libres> libres' + ring of spent/income; each category 'gastado de presupuestado' + % (red + budget-over testID when spent > budgeted), ordered by % used; card 'Sin categoría de presupuesto' for the unassigned spend. Invalid/absent payload -> the old budget-only view (summaryService.getBudgetSpending returns null). 4 new tests (first run: 2 red because of test mistakes, duplicated 'US$ 400.00' and a string-vs-array children check; fixed the tests, not the screen). mobile tsc clean, jest 51 suites / 412 tests.
L7 (evidence, T3): MetasScreen GoalCard shows 'Faltan <left> · <mmm yyyy>' (creation date + planned months) for goals not yet reached; only 'Faltan <left>' when the date/plan is unknown; nothing for reached goals. Existing hero/stats/ActionBar already matched design 06. Honest note: test and code were written together, no separate observed RED for this one; the full suite is the check. mobile tsc clean, jest 51 suites / 413 tests.
