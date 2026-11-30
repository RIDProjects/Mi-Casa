# Registro de gastos: solo Mercado y Salida (diseño A)
Branch feat/registro-mercado-salida (stacked on feat/mobile-rediseno-a). No push/PR/deploy/prod migration until the user reviews.
Design: design/registro-gastos-mercado-salidas/02-a-barra-rapida.html (user chose A).

## Specs
- S1: "el registro de gastos sale de lo presupuestado en compras que son compras de mercado salidas y otros, esos otros los vamos a eliminar de todo el sistema ya que los registraremos en movimientos" -> only two household types remain: Mercado and Salida. Transporte, Hogar, Salud, Ocio, Shopper, Otros disappear from creation, filters, summaries, web and mobile.
- S2: "para los gastos de la compra o comida son mercado o salida no va a haber mas" -> no other type may be created.
- S3: "dame un hibrido entre a y b" / "me quedo con el a" -> mobile form is design A: segment Mercado | Salida, product bar (Producto, cantidad 1, Precio CUP) + store/place field, running list of lines, total of the purchase, budget remaining, "Guardar compra". Salida: lugar, monto, fecha, nota, "Guardar salida".
- S4 (revised, L6): NO new table. "Mercado" is the monthly shopping list that already exists (PurchaseList by month, PurchaseItem: name, quantity, unitPrice, currency, lugar). The mobile Mercado form adds products to that list with their store; household_expenses keeps only manual Salidas.
- S5 (revised, L6): the 17 prod rows (Otros 7, Salidas 4, Comida 3, Hogar 2, Ocio 1) all become Salida; the original category is kept in a new legacy column so it is reversible. User chose "Sin tabla nueva; antiguos a Salida".
- S6: budget overrun warns but never blocks saving; saving a Mercado purchase with no lines is disabled with a reason.
- S7: the Salidas-vs-budget comparison and totalCompras/totalSalidas keep their current meaning.

## Tasks
- [x] T1 backend (commit 833a1c6): migration adds legacy column and sets all rows to Salidas; create/update accept only Salidas (default); no new table. S1 S2 S5 S7. Inline. Risk item 1 (rewrites stored data) -> own commit.
- [x] T2 web registro-gastos (commit 59fc844): remove the other categories from the form and filters, functional only. S1 S2.
- [x] T3 mobile (commit fcd5f42): design A. Mercado adds PurchaseItems to the month list (existing API) with store; Salida creates a household expense; registry grouped Mercado/Salidas. S1 S3 S6.
- T4 verify (tsc, jest, backend tests, migration up/down on a local copy), docs, record slice boundary. No push.

## Log
L1 (user, verbatim): "es que el registrar gastos deberia ser como [captura: Producto / 1 / Precio CUP / Tienda-lugar] esto ya que no es tanto registrar un gasto como registrar una compra de alimentos o algo asi puedes buscar referencias para revisar eso"
L2 (user): "por ejemplo el registro de gastos sale de lo presupuestado en compraas que son compras de mercado salidas y otros esos otros los vamos a eliminar de todo el sistema ya que los registraremos en movimientos entonces abreme un desing para la parte de registro de gastos y ponme la captura que te pase para ver que hacemos pero pieza en que para los gastos de la compra o comida son mercado o salida no va a haber mas"
L3 (user): "dame un hibrido entre a y b" -> then "me quedo con el a"
L4 (user answers): legacy data -> "Reasignarlos a Mercado o Salida"; storage -> "Tabla de compras con líneas"
L5 (evidence): prod household_expenses = Otros 7, Salidas 4, Comida 3, Hogar 2, Ocio 1 (read-only query). Stored enum values stay 'Comida'/'Salidas' (UI label Mercado/Salida) to avoid renaming a contract web+mobile consume; revisit at review.
L6 (assistant correction, verbatim to user): I said a household expense was one row and that the purchase concept did not exist. Wrong: the user's capture is the shopping-list add-item form, and PurchaseItem already stores producto, cantidad, precio, moneda and lugar; the registry already sums those as Mercado and lists manual expenses as Salidas/Otros. So the "tabla de compras con lineas" choice was moot. Re-asked; user chose: "Sin tabla nueva; antiguos a Salida (recomendada)".
L7 (decision): DB enum values stay untouched (removing Postgres enum values is risky); the app only accepts Salidas. 'otros' in the month payload stays as an empty bucket for older clients.
L8 (evidence, T1): RED 8 tests (7 removed categories + default Salidas) -> GREEN; backend tsc clean, jest 48 suites / 432 tests. Migration 1792700000000-HouseholdExpensesOnlySalidas tested up, down, up, up on a scratch Postgres with one row per old category: up -> all Salidas + legacyCategory kept; down -> exact original categories; re-up idempotent. NOT run on prod; needs a backup first.
L9 (evidence, T2): RED 2 tests (no Otros gastos section, no Categoría picker + saves as Salidas) -> GREEN; web tsc + next lint clean, jest 32 suites / 147 tests. Visual design untouched (only removed the Otros card, summary row and category select).
L10 (evidence, T3): RED->GREEN. MercadoPurchaseForm.tsx (new, 8 tests): store + product lines (name, qty, price, currency), running total, budget-of-purchases bar with overrun warning that never blocks, disabled save with reason when no lines, saves lines into the month PurchaseList (creates it if missing), failed line keeps only unsaved lines. AddHouseholdExpenseScreen: segment Mercado|Salida (Mercado default; edit opens Salida), title via setOptions 'Registrar compra'/'Registrar salida', Salida has no category picker and always sends Salidas. ExpenseRegistryScreen: no Otros gastos section/row; ActionBar 'Registrar compra o salida'. mobile tsc clean, jest 51 suites / 406 tests. Not yet seen rendered (web harness in /tmp was wiped by macOS; rebuild pending, T4).
