# Audit fixes: month independence, currency rates and automatic processes

Fixes from the read-only audit of 2027-01-01 (backend + mobile + web). Every month must be independent: dates in America/Havana, amounts frozen with the rate of their date, automatic processes idempotent per month. Branch `feat/auditoria-meses`, stacked on `feat/home-saldo-real`.

## Specs

- S1. User request (verbatim): "bueno reanaliza la app para ver que otros errores hay en cuestion de calculos cambios y cosas automaticas para que no vaya a haber problemas de numeros de un mes para otro cada mes es independiente"
- S2. User chose to fix all groups (verbatim): "A · Fechas y cortes de mes", "B · Tasas de cambio", "C · Plan vs real", "D · Automáticos y sin conexión".
- S3. (A) Every "today"/"current month" in backend, mobile and web is computed in America/Havana (backend `currentMonthInAppTimezone`), never server UTC nor device clock: default period of `/transactions` and recurring `generate`, net-worth monthly snapshot, client date defaults and month pickers.
- S4. (A) A stored record's month always derives from its own date: `household_expenses.month` = `fecha` month on create and on every update that changes `fecha`; date inputs are normalized to `YYYY-MM-DD` in America/Havana before storing (an ISO timestamp `2026-02-01T02:00:00Z` is stored as `2026-01-31`).
- S5. (A) Screens do not stay on the previous month when the calendar month changes while the app or web stays open (month recomputed on focus/foreground and at midnight Havana; query keys follow it).
- S6. (A) Date arithmetic never overflows: "31 Jan + 1 month" = 28/29 Feb, "31 Mar − 1 month" = 28/29 Feb; averages over N months divide by the months actually covered and exclude the partial current month where documented. Card payment countdown shows "today"/0 on the payment day. Goal target month uses clamped month arithmetic.
- S7. (B) User choice (verbatim) for old data: "La del día de cada gasto" — "Usa la tasa guardada de esa fecha; si no hay, la más cercana anterior." Every real spending record (movements, Salidas, Compra items) stores its local amount and rate at write time; reads of past months never reconvert with today's rate. Existing rows are backfilled with the rate on or before their date (production migration only after a backup).
- S8. (B) Conversions never silently treat a missing rate as 1 and never use a rate dated after the record date when an earlier one exists; editing a record only reconverts when amount, currency or date changed. Financial-independence goal converts each income source to local currency like the budget summary.
- S9. (B) User choice (verbatim) for changing the house local currency: "Convertir todo al cambiarla" — "Movimientos, deudas, tarjetas, metas, fondo y activos se convierten con la tasa de cada fecha." After a change no amount remains in the old currency labeled as the new one.
- S10. (C) Numbers labeled as this month's performance use real data of the month (same rule as `/summary.month`): health score savings/overspend, mobile "Tasa de ahorro", web dashboard advisory; emergency-fund months covered use the fund's current balance, not its target; web analytics never fabricates "Hormiga" values (real data only).
- S11. (D) Recurring transactions generate at most once per (recurring, month) even with repeated or concurrent calls; day 29-31 maps to the month's last day when shorter; generation runs automatically once a month in America/Havana.
- S12. (D) Offline: cached responses from a previous Havana month are never shown as current data without a visible "saved on <date>" notice; month-scoped screens without a month parameter do not present last month's cache as this month.
- S13. (D) User choices (verbatim) for monthly installments: advance "Cuotas (compras a plazos)", "Préstamos", "Deudas con abono fijo", "Pago mínimo de tarjetas"; how: "Me avisa y yo confirmo" — "El día de vencimiento te llega un aviso y con un toque lo confirmas; sin confirmación no cambia nada." A confirmed payment is registered once per (obligation, month) and counts as real spending of that month.

## Tasks

| ID | Specs | Route | Commit |
| --- | --- | --- | --- |
| T1 | S3, S4, S6 | writer: backend dates (period defaults, recurring month, net-worth snapshot, date normalization, household month from fecha, clamped month math in insights/EF coverage) | pending |
| T2 | S3, S5, S6 | writer: mobile Havana today/month helper, month rollover, Tarjetas payday, Metas month | pending |
| T3 | S3, S4, S5, S6 | writer: web same fixes (dashboard constants, transacciones, registro-gastos mes from fecha, purchases, tarjetas, metas) | pending |
| T4 | S10 | writer: plan vs real (health score, insights EF balance, mobile savings rate, web advisory, analytics hormiga) | pending |
| T5 | S11 | writer: recurring idempotency + day clamp + monthly cron (Risk: item 4) | pending |
| T6 | S12 | writer: mobile offline cache staleness notice | pending |
| T7 | S7 | writer: freeze rate/local amount on Compra items + backfill migration (Risk: item 1) | pending |
| T8 | S8 | writer: rate lookup rules, edit reconversion, FI goal conversion, web missing-rate handling | pending |
| T9 | S9 | writer: convert all persisted amounts when local currency changes (Risk: item 1) | pending |
| T10 | S13 | writer: backend due-day reminders + confirm endpoint, idempotent per obligation/month | pending |
| T11 | S13 | writer: mobile confirm UI for reminders | pending |
| T12 | S1-S13 | verify: suites + independent verifier per high-risk unit | pending |

## Log

- L1 (user, original request): "bueno reanaliza la app para ver que otros errores hay en cuestion de calculos cambios y cosas automaticas para que no vaya a haber problemas de numeros de un mes para otro cada mes es independiente"
- L2 (audit evidence): 20 findings shown in UI table `audit-meses`; backend findings cite period.util.ts:14, recurring-transactions.service.ts:79-83, household-expenses.service.ts:119/160, net-worth.service.ts:44-47, emergency-fund.service.ts:97-104, summary.service.ts insights (optimalFund) and health score, house-currencies getRates/setLocal/findRateOnOrBefore, budget.service FI goal; client findings cite mobile utils/dates.ts:15-37, readCache.ts, TarjetasScreen.tsx:37-45, MetasScreen.tsx:75-79, web dashboard.tsx:29-36, lib/currency.ts:55-62, analytics.tsx:118-134, registro-gastos.tsx:264-296, metas.tsx:255.
- L3 (user decisions): groups A, B, C, D; installments: all four types, "Me avisa y yo confirmo"; old rates: "La del día de cada gasto"; local currency change: "Convertir todo al cambiarla".
