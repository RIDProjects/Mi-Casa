# Extras tras R4/R5 (Patrimonio, Deudas, Tarjetas, resto)
Branch feat/mobile-rediseno-r5 (stacked on feat/mobile-rediseno-r4). No push/PR/deploy/prod migration until the user reviews.

## Specs
- S1: user (verbatim): "si y si y luego continua con el resto de los cambios" -> answering the assistant's two questions: (1) add the optional "pago mínimo" field to Tarjetas; (2) "¿Quieres seguimiento de abonos en Deudas?" -> yes; plus the two small items proposed (Patrimonio "este mes", Deudas health label).
- S2 (design 10): Patrimonio shows "+8.200 este mes" under the net worth = current net worth minus the previous month's, from the existing history; hidden when there is no previous month.
- S3 (design 13): Deudas shows the debt-health verdict ("Salud buena") that the backend already computes (/summary/debt-health, DebtHealthCard on Inicio).
- S4 (design 07): a credit card can store an optional minimum payment; Tarjetas shows "Pago mínimo X" when set. "Pagar" button stays out (needs a definition).
- S5 (design 13): each debt can receive abonos (partial payments); the debt shows "% pagado" and the remaining amount; a debt becomes paid when abonos cover it. Shared computations that use a debt amount must use the remaining amount.
- S6: "el resto de los cambios" = Salida with fecha and nota (design), "Registrar esta compra como movimiento" at the end of a shopping list, and the outings budget warning when the outing is in USD. NOT included: Más live values (the user asked to keep Más as it was), custom keypad / big amount (user kept the native keyboard).

## Tasks
- [x] (commit da8210b) X1 Patrimonio "este mes" (mobile). S2.
- [x] (commit da8210b) X2 Deudas health label (mobile). S3.
- [x] (backend b59afae, mobile 3cbc362) X3 Tarjetas pago mínimo (backend nullable column + migration + DTO, mobile form and display). S4. Risk: none (additive nullable column).
- X4 Deudas abonos (backend table + migration + endpoints, shared computations, mobile). S5. Risk: item 1/3 (new stored data; changes what "amount" means for shared totals) -> own commits, backup before prod.
- X5 Salida fecha/nota, compra como movimiento, USD warning. S6.

## Log
L1 (user, verbatim): "si y si y luego continua con el resto de los cambios"
L2 (evidence X1/X2): PatrimonioScreen shows '+/-<amount> este mes' = current net worth minus the snapshot of the month right before the current one (hidden when that month is missing); tests pin today to 2026-11 via a mocked currentMonthLocal. DebtsSummaryScreen shows DebtHealthCard (same query key as Inicio, hidden for sin_deudas). Tests written together with the code (no separate RED observed). mobile tsc clean, jest 51 suites / 424 tests.
L3 (evidence X3): backend: nullable column credit_cards.minimumPayment (entity + additive migration 1792800000000, down drops it), DTO pagoMinimo (number >= 0, null clears), toFrontend returns pagoMinimo (null or Number). RED seen first (service spec did not compile; DTO accepted invalid values). Found a PRE-EXISTING bug while testing: CreditCardsService.update copied omitted DTO fields as undefined over the card, so the response reported empty values for fields the client did not send; update now applies only the sent fields (shared-code change in update only; create unchanged). backend tsc clean, jest 51 suites / 451. Mobile: form field 'Pago mínimo (opcional)' (validated, null clears on edit), list line 'Pago mínimo: X'; mobile tsc clean, jest 51 / 428. Migration only exercised through local synchronize; trivial ADD/DROP COLUMN IF [NOT] EXISTS, run on prod only after a backup.
