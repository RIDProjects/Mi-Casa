# Rediseño visual móvil — dirección A (Pro-Ledger evolucionado)
Branch: feat/mobile-rediseno-a (from feat/edicion-por-pais; keeps the edition filter). **Do NOT push, open PRs, deploy or run eas update until the user reviews.** OTA only: no new native modules (no react-native-svg, reanimated, linear-gradient, haptics, secure-store).
Visual source of truth: design/mobile-desde-cero/ (artboards 01-13 light+dark, 14-17 editions). Tokens: finanzas-app/mobile/src/theme/tokens.ts (do not invent colors; the hero uses brand blue gradient approximated with a solid/two-tone View, no gradient lib).

## Specs
S1. "vamos a redisennar todo lo referente al visual de la parte mobile del sistema" — redesign the whole mobile visual.
S2. "el a estaria bien" — direction A (Pro-Ledger evolved: blue hero with ring on Inicio, wider cards, grouped lists, 4 destinations + center register button).
S3. "la verdad la app mobile tampoco quisiera perder el fondo" — keep `LedgerBackground` ("Libro contable") on every screen, unchanged.
S4. Navigation (artboards 01, 05): bottom tabs = Inicio, Movimientos, [center ➕ Registrar], Presupuesto, Más. "Gastos" (lista de compras, registro de gastos) and "Deudas" stop being tabs and become entries in Más. Más keeps the edition filter (modules) and groups.
S5. Registrar (artboard 02): the center ➕ opens the movement form from any tab. Keep ALL existing fields, validation, multi-currency and payment-method behavior of MovimientoForm; only the presentation changes (amount hero, category chips, budget-excess banner as in the artboard). Keep the native keyboard (no custom keypad) so decimal/multi-currency input keeps working.
S6. Every screen listed in artboards 01-13 gets the A look in light AND dark: Inicio, Movimientos, Presupuesto, Más, Metas, Tarjetas, Cuotas, Fondo de emergencia, Patrimonio, Vencimientos, Perfil, Deudas. Existing behavior (data, forms, navigation, delete account, notifications, edition filter, country sheet) keeps working.
S7. "no subas nada hasta que revisemos" — commits on the feature branch only.

## Tasks
- [x] R1 (S4,S5) Navigation shell: MainTabs 4 destinations + center register button, Presupuesto tab, move Gastos/Deudas stacks under Más, re-point every navigate() to moved routes, Registrar opens MovimientoForm modal. Route: inline (worker failed to start: duplicate gentle-pi extension conflict on `codemode`). Commit: dad55a9
- [x] R2 (S2,S3,S6) Inicio (DashboardScreen) per artboard 01. Route: inline. Commit: 15316aa
- [x] R3 (S2,S5,S6) Movimientos list + Registrar form per artboards 02-03. Route: inline. Commit: 5d0bf7d (Movimientos), 372dc3f (form chips)
- [ ] R4 (S2,S6) Presupuesto + Metas per artboards 04, 06. Route: worker. Commit: -
- [ ] R5 (S2,S6) Más + Tarjetas, Cuotas, Fondo, Patrimonio, Vencimientos, Perfil, Deudas per artboards 05,07-13. Route: worker. Commit: -
- [ ] R6 (S1,S7) Integration: jest + tsc, web harness check light/dark, differential check of navigation, no push. Route: inline. Commit: -

## Log
L1. user: "vamos a redisennar todo lo referente al visual de la parte mobile del sistema"
L2. user: "quiero que olvides lo anterior y vamso a empezar desde cero con todo el redisenno" -> new design mobile-desde-cero; choice: explore both brand directions.
L3. user: "el a estaria bien ahora muestrame el modo claro y el oscuro"
L4. user: "quedate solo con lo ultimo y mustrame cada ventana por separado" / "y los que estan en el mas tambien"
L5. user: "la verdad la app mobile tampoco quisiera perder el fondo"
L6. user: "perfecto puedes empezar la impelmentacion pero no subas nada hasta que revisemos" (edition feature, same rule applies here)
L7. user: "si puedes avanzar con el redisenno"
L8. agent decision (flag to user): keep native keyboard in Registrar instead of the artboard's custom keypad, to preserve decimal and multi-currency input.

L9. R1 evidence: tsc clean; jest 49 suites/385 tests (MasScreen tests updated: Presupuesto left Más, 10 destinations; new navigation/__tests__/MainTabs.test.tsx: 4 tabs, no Gastos/Deudas tabs, center button opens MovimientoForm). Incident: an earlier `npm install --no-save --no-package-lock react-dom react-native-web` drifted react-test-renderer to 19.3.1 and broke jest; fixed with `npm ci` (node_modules only, package.json/lock untouched). Web harness deps must be re-added respecting the lockfile.

L10. R2 evidence: tsc clean; jest 49/385. Hero = brand blue card with white ring + 'Te quedan este mes' + per-day line; removed the Disponible and Fondo Emergencia stat cards (Disponible duplicated the hero; Fondo lives in Más); added 'Últimos movimientos' (3 latest of the month, new query ['transactions-recent']). Kept advisory, Ingresos/Gastos, debt health, vencimientos row, cards, cuotas. Not yet checked visually (web harness pending).

L11. R3 evidence: tsc clean; jest 49 suites/388 tests. Movimientos: type filter chips (list only, balance stays whole month), day groups (Hoy/Ayer/date), Ingresos/Gastos in two columns, rows with icon tile, ActionBar removed (center + button registers; test updated). Registrar form: only chip restyle (pills, brand fill when active), all fields/validation untouched. NOT done from artboard 02: amount hero, custom keypad (L8), and the budget-excess banner (needs budget data: new behavior, not a visual change) -> candidate follow-up, ask the user.

L12. user: "en ves de presupuesto mejor pon deuda" -> S4 amended: bottom tabs = Inicio, Movimientos, [+], Deudas, Más. Presupuesto goes back into Más (Finanzas group); Deudas leaves Más. Commit f6d1019; tsc clean, jest 49/388.
L13. user question (answered, no code): a Movimiento with category Comida does not touch the shopping list; Lista de compras items are excluded from the Inicio summary (summary.service: market purchases out of scope), Registro de gastos shows list purchases grouped by place. Proposal pending user OK: 'Registrar esta compra como movimiento' button at the end of a list.

L14. user: "cuando le des al + vamos a preguntar movimiento o compra y de ahi vamos a seguir con el flujo que el usuario determine" -> S5 amended: center + opens a chooser (components/RegisterChooser): Movimiento -> MovimientoForm, Compra -> Más > ShoppingList; Compra hidden when the user's edition lacks module `compras`. Commit 7bf4a10; tsc clean, jest 50/394. Shopping-list budget still comes from the budget line flagged isShoppingBudget (unchanged). NOT done: 'register this purchase as a movement' at the end of a list (pending user OK).

L15. user: "quitar el apartado de movimientos ... y poner otro del mas otro que hay que valorar cual" -> chosen by user from my valuation (Presupuesto: 4 houses, 17 lines): tabs = Inicio, Deudas, [+], Presupuesto, Más. Movimientos list now reachable from Más (module transacciones) and Inicio 'Ver todos' (root route). Commit ab6da6c; tsc clean, jest 50/396 (added Dashboard tests for recent movements).

L16. user: "no entiendo porque registrar gasto y registrar movimiento se parecen tanto cuando cumplen funciones muy diferentes" -> analysis: both record an expense (description, amount, currency, category, date); only place vs payment method/income differ; prod: household_expenses 17 rows in 1 house, transactions 21 in 3 houses; both feed the Inicio summary. User chose 'dejar ambos pero diferenciarlos' (over hiding in Cuba / unifying). Done (mobile only): Más entry 'Registro de gastos' -> 'Gastos del hogar' (hint 'Detalle por lugar: mercado, salidas, shopper'), button/titles 'Registrar gasto del hogar', one-line hint on each form saying when to use the other. Commit 5b98516; tsc clean, jest 50/398. Open: unifying both registers needs a data migration (high risk), separate task if confusion persists. Web untouched.

L17. user: "el registrar gastos deberia ser como [captura: Producto / 1 / Precio CUP / Tienda-lugar] ... el registro de gastos sale de lo presupuestado en compras que son compras de mercado salidas y otros, esos otros los vamos a eliminar de todo el sistema ya que los registraremos en movimientos ... abreme un diseño para la parte de registro de gastos y ponme la captura" -> design/registro-gastos-mercado-salidas/ (01 punto de partida con la captura, 02 A barra rápida, 03 B recibo, 04 C dos pasos). Scope fixed by user: only Mercado and Salida; Transporte/Hogar/Salud/Ocio/Shopper/Otros leave Gastos del hogar. NO code yet: removing categories touches stored data (household_expenses, 17 rows in 1 prod house) = high risk, needs a migration decision first.
