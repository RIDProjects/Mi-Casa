# Edición por país (Cuba vs internacional), un solo backend
Branch: feat/edicion-por-pais (from origin/dev). Flow: PR -> dev -> staging -> main. **Do NOT push or deploy until the user reviews.** Mobile ships by OTA.
Hard constraints: web visual design untouched (only filter menu + country dialog/setting with existing components); mobile keeps the LedgerBackground; no new native modules; hiding a module never deletes data (API keeps answering).

## Specs
S1. "para los de cuba vamos a eliminar varias cosas que aquí en este país no se estilan y para nivel internacional algo más robusto" — one backend, edition decided by country of residence.
S2. "por país de residencia actual vamos a filtrar que mostrar para los de cuba y que para el resto del mundo" — `users.country` (ISO-2, nullable). `CU` => Cuba edition; any other country => international (full).
S3. "para cuba los vencimientos tampoco es que se usen" — Cuba edition hides: tarjetas, cuotas, creditos, inversiones, reportes, simulador, payoff, vencimientos. Cuba keeps: dashboard, presupuesto, transacciones, ahorros, fondo-emergencia, patrimonio, deudas, compras, registro-gastos, notificaciones.
S4. Existing users have no country: they are asked once on entry ("¿Dónde resides?"); until they answer (or tap "Más tarde") they see the full edition, exactly like today. Country is changeable in Perfil (mobile) / Configuración (web).
S5. "la web si no quiero tocar el diseño original" / "la app mobile tampoco quisiera perder el fondo" — no visual redesign of web; mobile keeps its ledger background.
S6. "no subas nada hasta que revisemos" — commit on the feature branch only; no push, no PR, no deploy, no prod migration.

## Contract (backend -> clients)
- Module keys (string): dashboard, presupuesto, transacciones, vencimientos, ahorros, fondo-emergencia, inversiones, patrimonio, deudas, creditos, cuotas, payoff, simulador, tarjetas, compras, registro-gastos, reportes, notificaciones.
- `user.country: string | null`, `user.modules: string[]` on the login response `user` and on the current-user endpoint (`/auth/me` or equivalent). country null => modules = all keys.
- Setting country: existing profile/user update endpoint accepts `country` (`^[A-Z]{2}$`, uppercase). Invalid => 400.
- Clients: hide an item when `modules` is present and lacks its key; if `modules` is absent (old backend) show everything.

## Tasks
- [x] T1 (S1,S2,S3,S4) Backend: migration `1792600000000-AddUserCountry`, `editions` module map, login + me return country/modules, country settable. TDD. Route: worker. Commit: 338982e (migration+entity), 810202b (backend)
- [x] T2 (S3,S4,S5) Web: Sidebar filtered by modules (original look), route guard for hidden pages, country dialog + Configuración field with existing components. Route: worker. Commit: 1c7a968
- [x] T3 (S3,S4,S5) Mobile: AuthContext/User types, MasScreen + navigation filtered by modules, country sheet + Perfil row; keep LedgerBackground. Route: worker. Commit: e424530
- [~] T4 (S6) Integration check: run all three test suites, tsc/lint/build, differential check that a user without country sees the same as before. Route: inline. Commit: -

## Log
L1. user: "todo esto viene a raiz de que varios clientes se me han quejado de que todo el sistema es muy grande y engorroso ... si quiero hacer separaciones entre cuba y el resto del mundo para los que esten en cuba vamos a eliminar varias cosas que aqui en este pais no se estilan y para nivel internacional si quisiera algo mas robusto y usable al dia de mañana"
L2. user: "consulta el uso real a ver que tal luego vamos a hacerlo como me dijiste un solo backend lo que por pais de recidencia actual vamos a filtrar que mostrar para los de cuba y que para el resto del mundo"
L3. user: "para cuba los vencimientos tampoco es que se usen ni nada por el estilo"
L4. user: "ok pero la web si no quiero tocal el disenno original que tiene y la verdad la app mobile tampoco quisiera perder el fondo"
L5. user: "perfecto puedes empezar la impelmentacion pero no subas nada hasta que revisemos"
L6. user choices: existing users asked once on entry; extra Cuba hides = Reportes, Simulador y Liquidar deudas (Patrimonio stays).
L7. evidence (prod, read-only): 11 users, 9 houses; zero rows in credit_cards, cuotas, loans, investments, assets, recurring_transactions.

L8. T4 evidence (inline): backend jest 47 suites/422 tests, tsc clean, nest build OK; web jest 32/147, tsc clean, lint 0 errors; mobile jest 48/380, tsc clean. Clients switched from PUT /users/:id (needs users:edit) to the new self-service PATCH /auth/profile. Native review is DUE (assess: nativeRisk high, auth hot path, 1192 lines) and NOT run: needs user consent. Nothing pushed.
