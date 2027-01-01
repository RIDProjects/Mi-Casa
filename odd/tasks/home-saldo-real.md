# Home "Te quedan este mes" shows real remaining money

Mobile home hero currently shows the budget's planned surplus (`budget.available`). It must show budget income minus what was really spent this month. Branch `feat/home-saldo-real` (from `origin/dev`).

## Specs

- S1. User question (verbatim): "porque el home de la app me dice que me quedan 514 usd si este mes no se ha gastado nada ?"
- S2. User choice (verbatim option chosen): "Lo que queda de verdad este mes" — "Ingresos del presupuesto menos lo gastado realmente este mes (movimientos + Compras + Salidas + cuotas). Empieza el mes en el total y baja a medida que gastas."
- S3. With zero real spending in the current month, the hero amount equals the budget's monthly income (in the house local currency), not the planned surplus.
- S4. Each real expense of the current month lowers the hero amount by its value converted to the house local currency: expense movements (transactions of type gasto), Compras and Salidas (household expenses), and debt installments/abonos paid this month. The same money is never counted twice (e.g., if paying a debt installment also creates a gasto movement, it counts once).
- S5. "This month" is the current calendar month in the app timezone (`currentMonthInAppTimezone`, America/Havana), the same rule the backend already uses for household expenses.
- S6. When the hero goes negative the existing "Te pasaste este mes" state applies (unchanged UI logic).
- S7. Contract safety: existing `/summary` fields keep their meaning (`budget.totalIncome`, `budget.totalExpenses`, `budget.available` stay the planned values); new data is additive. Web frontend unchanged.

## Tasks

| ID | Specs | Route | Commit |
| --- | --- | --- | --- |
| T1 | S2-S5, S7 | writer: backend additive real-month block in `GET /summary` + tests | e4c1ba8 (done: focused 19/19, full backend 65 suites/541, tsc 0) |
| T2 | S2, S3, S6 | writer: mobile home hero uses the new block (fallback to old value if absent) + tests | eae5fae (done: focused 22/22, full mobile 67 suites/622, tsc 0) |
| T3 | S1-S7 | verify: suites re-run (spot checks 19/19, 22/22); native assess medium, reviewDue false, no independent verifier required; Risk: none | done |

## Log

- L1 (user, original request): "porque el home de la app me dice que me quedan 514 usd si este mes no se ha gastado nada ?"
- L2 (diagnosis): hero = `budget.available` = planned income − planned expenses − auto debt (`backend/src/budget/budget.service.ts:312`, mapped in `mobile/src/utils/summary.ts:12-16`); real movements, Compras and Salidas are ignored.
- L3 (user decision): chose "Lo que queda de verdad este mes" (S2).
- L4 (T1 result): `/summary` now returns `month: { income, spent, remaining }`; spent = gasto movements + Compras + Salidas (`householdExpensesService.sumLocalSpendingForMonth`) + debt abonos (`debtsService.sumPaidForMonth`); no overlap between stores found. Jest must run with arm64 node (`/Users/rid/.nvm/versions/node/v24.20.0/bin`).
- L5 (close): slice boundary: 2 commits, 510 authored lines (backend e4c1ba8, mobile eae5fae); deliver as one PR to dev or split backend/mobile. Backend must deploy before the mobile OTA. Not pushed.
