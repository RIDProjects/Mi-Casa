# Registro de gastos: solo Mercado y Salida (diseño A)
Branch feat/registro-mercado-salida (stacked on feat/mobile-rediseno-a). No push/PR/deploy/prod migration until the user reviews.
Design: design/registro-gastos-mercado-salidas/02-a-barra-rapida.html (user chose A).

## Specs
- S1: "el registro de gastos sale de lo presupuestado en compras que son compras de mercado salidas y otros, esos otros los vamos a eliminar de todo el sistema ya que los registraremos en movimientos" -> only two household types remain: Mercado and Salida. Transporte, Hogar, Salud, Ocio, Shopper, Otros disappear from creation, filters, summaries, web and mobile.
- S2: "para los gastos de la compra o comida son mercado o salida no va a haber mas" -> no other type may be created.
- S3: "dame un hibrido entre a y b" / "me quedo con el a" -> mobile form is design A: segment Mercado | Salida, product bar (Producto, cantidad 1, Precio CUP) + store/place field, running list of lines, total of the purchase, budget remaining, "Guardar compra". Salida: lugar, monto, fecha, nota, "Guardar salida".
- S4: user chose "Tabla de compras con lineas": a Mercado purchase stores its lines (producto, cantidad, precio) in a child table; the header row stays in household_expenses so summaries and budget keep working.
- S5: user chose "Reasignarlos a Mercado o Salida" for the 17 prod rows (Otros 7, Salidas 4, Comida 3, Hogar 2, Ocio 1). Proposed mapping, to confirm at review: Comida/Hogar/Otros/Shopper/Transporte/Salud -> Mercado; Salidas/Ocio -> Salida. Keep the original value in a legacy column so it is reversible.
- S6: budget overrun warns but never blocks saving; saving a Mercado purchase with no lines is disabled with a reason.
- S7: the Salidas-vs-budget comparison and totalCompras/totalSalidas keep their current meaning.

## Tasks
- T1 backend: lines table + migration (remap, legacy column, enum narrowed), DTO lines, totals, tests. S1 S2 S4 S5 S7. Route: inline. Risk item 1 (rewrites stored data) -> own commit.
- T2 web registro-gastos: only Mercado/Salida, functional change only (no visual redesign). S1 S2.
- T3 mobile: design A form + registry grouped Mercado/Salidas, types. S1 S3 S6.
- T4 verify (tsc, jest, backend tests, local migration up/down on a copy), docs, record slice boundary. No push.

## Log
L1 (user, verbatim): "es que el registrar gastos deberia ser como [captura: Producto / 1 / Precio CUP / Tienda-lugar] esto ya que no es tanto registrar un gasto como registrar una compra de alimentos o algo asi puedes buscar referencias para revisar eso"
L2 (user): "por ejemplo el registro de gastos sale de lo presupuestado en compraas que son compras de mercado salidas y otros esos otros los vamos a eliminar de todo el sistema ya que los registraremos en movimientos entonces abreme un desing para la parte de registro de gastos y ponme la captura que te pase para ver que hacemos pero pieza en que para los gastos de la compra o comida son mercado o salida no va a haber mas"
L3 (user): "dame un hibrido entre a y b" -> then "me quedo con el a"
L4 (user answers): legacy data -> "Reasignarlos a Mercado o Salida"; storage -> "Tabla de compras con líneas"
L5 (evidence): prod household_expenses = Otros 7, Salidas 4, Comida 3, Hogar 2, Ocio 1 (read-only query). Stored enum values stay 'Comida'/'Salidas' (UI label Mercado/Salida) to avoid renaming a contract web+mobile consume; revisit at review.
