# 13. Matriz Consolidada de Evidencias (16 Criterios Técnicos IS488)

> **Estado actualizado de entrega:** La matriz conserva las observaciones históricas de QA y de carga que se detallan más abajo. La implementación `final-product-delivery` contiene cambios locales posteriores que aún no están publicados ni desplegados; por tanto, aquellas observaciones no prueban la versión actual. La ejecución local reciente registró 1.433 pruebas generales aprobadas, siete pruebas PostgreSQL de proyectos y membresías y la [E2E consolidada](../evidence/epic-010-final-d-local-1797498947605/results.json). Quedan 184 casos SQL sin ejecutar y la aceptación funcional remota pendiente. Las pruebas OAuth de la composición usada por la aplicación rechazaron firmas falsificadas; el fallo de caracterización del proveedor integrado no utilizado se conserva documentado en [HANDOFF.md](../HANDOFF.md). El ZIP anterior contiene 21 archivos binarios que no fueron analizados como texto. No se ha verificado aún el CD corregido en GitHub Actions.

Esta matriz consolida las evidencias reproducibles, archivos fuente, especificaciones OpenSpec, pruebas automatizadas, métricas reales y límites de entorno del Sistema de Seguimiento de Proyectos Académicos IS488. La evidencia de carga corresponde al commit de runtime `43a11be` y a la versión activa de QA `0ee24eb2`; el código de `apps/api` y `apps/web` en el worktree de cierre no difiere de ese commit.

**Actualización 2026-12-17 (reconciliación posterior al PR #21):** Comparación con `main` (`101c6c5e`) confirma que los commits `a354c89` y `9591d5e` posteriores al merge solo cambian documentación; el código de API/web no difiere del head fusionado. QA continúa en Worker versión `0ee24eb2-140a-496b-8756-05f68dc40590`, asociada en el registro previo con `43a11be`; no se redesplegó ni repitió smoke. Se reconciliaron los cinco JSON k6 individuales y se diagnosticaron las inconsistencias de CD sin atribuirles una causa no demostrada.

> **Regla de veracidad (`CONSTITUTION.md` Art. V):** Toda métrica aquí registrada distingue explícitamente entre ejecución **local aislada** (Node/Vite/`sessionFetch`/PostgreSQL 18 loopback), **CI automatizado** (GitHub Actions) y **entorno remoto staging/producción** (sujeto a autorización Nivel E y cierre paralelo de D09).

---

## Resumen de los 16 Criterios de Evaluación

| # | Criterio | Especificación / ADR | Implementación Principal | Verificación y Evidencia Real | Estado / Límite Declarado |
|---|---|---|---|---|---|
| **01** | **Problema, alcance y requisitos (FR/NFR)** | [docs/01-product-vision-and-scope.md](01-product-vision-and-scope.md), [docs/02-requirements.md](02-requirements.md) | FR-001..FR-022 y NFR-001..NFR-014 trazados en `openspec/specs/` | `openspec validate --specs --strict` (7/7 especificaciones canónicas válidas) | **Cumplido** (reportes agregados avanzados pendientes de EPIC dedicado) |
| **02** | **Arquitectura modular y hexagonal (C4 alto/bajo nivel)** | [ADR-001](../ADR/ADR-001-modular-monolith-hexagonal.md), [docs/03-architecture.md](03-architecture.md) | `@is488/shared` (contratos/puertos) → `apps/api/application` → `apps/api/infrastructure` | 9 diagramas `.mmd` + SVG/PNG (`1400 px`) en [docs/architecture-diagrams/rendered/manifest.json](architecture-diagrams/rendered/manifest.json) | **Cumplido** |
| **03** | **API REST y contratos OpenAPI 3.1 + Zod** | [openspec/specs/platform-quality/spec.md](../openspec/specs/platform-quality/spec.md) | [openapi.contract.ts](../apps/api/src/infrastructure/openapi/openapi.contract.ts) + subcontratos | `openapi.contract.test.ts`, `ai-assistant.openapi.test.ts`, `review-notifications.openapi.test.ts`, `task-activity-correlation.contract.test.ts` | **Cumplido** |
| **04** | **Modelo de datos, integridad y migraciones versionadas** | [docs/04-data-model.md](04-data-model.md), [ADR-003](../ADR/ADR-003-postgresql-hyperdrive.md) | Migraciones `0001`–`0013` + [runner.ts](../apps/api/migrations/runner.ts) | Diagrama [09-er-database-schema.mmd](architecture-diagrams/09-er-database-schema.mmd), CI PostgreSQL 18 aislado (26/26 casos, run 62) | **Cumplido** (`0013` aplicada en QA; `0014` no aplicada y requiere autorización) |
| **05** | **Autenticación, sesiones seguras y RBAC** | [openspec/specs/identity-access/spec.md](../openspec/specs/identity-access/spec.md), [ADR-004](../ADR/ADR-004-authentication.md) | [better-auth.adapter.ts](../apps/api/src/infrastructure/auth/better-auth.adapter.ts), [session-worker.ts](../apps/api/src/infrastructure/auth/session-worker.ts) | [evidence/identity-access-session-flow/results.json](../evidence/identity-access-session-flow/results.json), OAuth Node sintético 4/4, Playwright check #1 (`HttpOnly`, `Secure`, `SameSite=Lax`, `0` tokens en `localStorage`) | **D01–D09 implementado y probado sintéticamente**; no se verificó con una cuenta real de Google Workspace |
| **06** | **Aislamiento horizontal/vertical y seguridad defensiva** | [docs/05-security-and-privacy.md](05-security-and-privacy.md) | Validación en servidor (`ListProjectsUseCase`, `RespondTeacherReviewUseCase`, rechazo `X-Dev-*`) | E2E checks #1 y #5 (`401` cabeceras forjadas, `403` auto-aprobación alumno, `404` proyecto ajeno) + `scripts/scan-secrets.mjs` (0 hallazgos) | **Cumplido** |
| **07** | **Kanban, concurrencia diferible y vista Lista paginada** | [openspec/specs/boards-tasks/spec.md](../openspec/specs/boards-tasks/spec.md) | [kanban-store.ts](../apps/api/src/infrastructure/postgresql/kanban-store.ts), [kanban-list.adapter.ts](../apps/api/src/infrastructure/postgresql/kanban-list.adapter.ts) | `KanbanBoard.pointer.test.tsx`, `kanban.sql.test.ts`, E2E check #3 (movimiento + reload + lista paginada) | **Cumplido** |
| **08** | **Colaboración, revisiones docentes y notificaciones append-only** | [openspec/specs/collaboration-reviews/spec.md](../openspec/specs/collaboration-reviews/spec.md), [ADR-006](../ADR/ADR-006-file-storage.md) | [reviews.route.ts](../apps/api/src/infrastructure/http/routes/reviews.route.ts), [review-notification-reader.repository.ts](../apps/api/src/infrastructure/postgresql/review-notification-reader.repository.ts) | `review.sql.test.ts`, [E2E consolidado, check #5](../evidence/epic-009-e2e/results.json); el resultado independiente de inbox no está presente en este worktree | **Cumplido** (solo enlaces/metadatos en v1) |
| **09** | **Auditoría inmutable y correlación (`X-Correlation-ID`)** | [openspec/specs/audit-notifications-reporting/spec.md](../openspec/specs/audit-notifications-reporting/spec.md) | `normalizeTaskActivityCorrelation`, `task_activity` append-only (`0008`) | `task-activity-correlation.route.test.ts`, `kanban-activity-correlation.sql.test.ts`, E2E check #3 | **Cumplido** |
| **10** | **Asistente IA ético y desacoplado (`AIProviderPort`)** | [openspec/specs/ai-assistant/spec.md](../openspec/specs/ai-assistant/spec.md), [ADR-005](../ADR/ADR-005-ai-provider.md) | [generate-project-ai-summary.use-case.ts](../apps/api/src/application/use-cases/generate-project-ai-summary.use-case.ts), [openrouter-ai.adapter.ts](../apps/api/src/infrastructure/adapters/ai/openrouter-ai.adapter.ts), [postgresql-ai-quota.adapter.ts](../apps/api/src/infrastructure/adapters/ai/postgresql-ai-quota.adapter.ts) | Tests con `FakeAIProvider` + E2E check #4 (`503 Service Unavailable` controlado sin afectar Kanban) | **Cumplido** (sin calificación automática; 0 llamadas pagadas en CI) |
| **11** | **Caché selectiva y CDN (privacidad por defecto)** | [ADR-007](../ADR/ADR-007-caching.md), `platform-quality` | [apps/web/public/_headers](../apps/web/public/_headers), middleware en [app.ts](../apps/api/src/infrastructure/http/app.ts) | [caching-policy.test.ts](../apps/api/src/infrastructure/http/caching-policy.test.ts): `/assets/*` `immutable`, HTML `no-cache`, `/api/openapi.json` `public, max-age=300, stale-while-revalidate=60`, privadas `no-store` + `Vary: Cookie`. **Verificado remotamente:** `CF-Ray` en respuestas de health y OpenAPI; políticas de caché observadas en QA | **Cumplido** |
| **12** | **Escalabilidad Frontend, Backend y PostgreSQL** | `docs/03-architecture.md` §3.10, `platform-quality` | `manualChunks` en [vite.config.ts](../apps/web/vite.config.ts), batch `findByIds` en [list-projects.use-case.ts](../apps/api/src/application/use-cases/list-projects.use-case.ts) | [frontend-bundle-metrics.json](../evidence/epic-009-scalability/frontend-bundle-metrics.json) (4 chunks JS), [pg-explain-metrics.json](../evidence/epic-009-scalability/pg-explain-metrics.json) (`exec` 0.034–2.886 ms con 60 proyectos/1800 tareas/600 notif.) | **Cumplido** (índice `0014` propuesto para post-D09) |
| **13** | **Pirámide de pruebas (unitarias, integración SQL, contrato)** | [docs/06-test-strategy.md](06-test-strategy.md) | Vitest (`@is488/shared`, `@is488/api`, `@is488/web`) + SQL runner CI | Local: 1 427 aprobadas, 191 omitidas por perfiles opt-in; lint, typecheck y build aprobados. PR #21 CI Baseline run 64: SQL 25/25, OpenSpec, quality/build, security/contracts y E2E aprobados. | **Cumplido**; ejecución SQL local no habilitada fuera del perfil CI |
| **14** | **Pruebas End to End reproducibles (Playwright)** | `docs/06-test-strategy.md` §6.1 | [tests/e2e/critical-flows.e2e.mjs](../tests/e2e/critical-flows.e2e.mjs) + [review-notification-inbox.e2e.mjs](../scripts/review-notification-inbox.e2e.mjs) | [evidence/epic-009-e2e/results.json](../evidence/epic-009-e2e/results.json) (6/6 flujos; PostgreSQL efímero, Chromium real, sin mocks HTTP ni proveedores externos) + 3 capturas con datos sintéticos | **Cumplido en local**; navegación alineada con la vista inicial de dashboard |
| **15** | **Pruebas de carga controladas (k6)** | `docs/06-test-strategy.md` §6.4 | [smoke.js](../tests/load/k6/smoke.js), [api-load.js](../tests/load/k6/api-load.js), [guard.js](../tests/load/k6/lib/guard.js), [run-k6-local.mjs](../scripts/run-k6-local.mjs) | QA público: 2–75 VUs, 288–10 918 requests, checks sin fallos, `http_req_failed.value=0`, p95 121.930–136.152 ms y 9.547–359.180 req/s. Los flags `false` del formato antiguo indican que los thresholds no fallaron; el agregado registra salida 0. | **Umbrales registrados aprobados para endpoints públicos**; falta carga autenticada representativa y no consta la versión exacta de k6 usada |
| **16** | **CI/CD automatizado, observabilidad, costos y gobernanza SDD** | [docs/07-deployment-and-operations.md](07-deployment-and-operations.md), [docs/08-git-and-openspec-workflow.md](08-git-and-openspec-workflow.md) | Workflows [security-and-contracts.yml](../.github/workflows/security-and-contracts.yml), [e2e.yml](../.github/workflows/e2e.yml), [load-test.yml](../.github/workflows/load-test.yml), [cd.yml](../.github/workflows/cd.yml) + [smoke-check.mjs](../scripts/smoke-check.mjs) | PR #21 se fusionó en `101c6c5e`; CI Baseline run 64 aprobó cinco jobs para `bcde56a`. Runs CD 23–26, 28 y 29: `failure`, 0 jobs; logs 404. Eventos `push` en feature contradicen el filtro que solo admite `main`; se identificó además `secrets.MIGRATION_DATABASE_URL` en `steps.if`, pero no se demostró causalidad histórica. | **CI del head fusionado aprobado. Diagnóstico CD parcial**, con causa de esos runs no demostrada. Dos commits documentales posteriores aún no están en `main`; no hubo deploy productivo |

---

## Detalle de Métricas Empíricas Observadas (EPIC-009)

### 1. Bundle Frontend (`vite build`)
- `dist/index.html`: `0.94 kB` (`gzip: 0.48 kB`) — política `no-cache, must-revalidate`
- `dist/assets/vendor-react-*.js`: `141.83 kB` (`gzip: 45.44 kB`) — política `public, max-age=31536000, immutable`
- `dist/assets/vendor-dnd-*.js`: `50.16 kB` (`gzip: 16.63 kB`) — política `public, max-age=31536000, immutable`
- `dist/assets/vendor-icons-*.js`: `12.35 kB` (`gzip: 2.71 kB`) — política `public, max-age=31536000, immutable`
- `dist/assets/index-*.js`: `228.41 kB` (`gzip: 57.30 kB`) — política `public, max-age=31536000, immutable`
- `dist/assets/index-*.css`: `26.36 kB` (`gzip: 5.38 kB`) — política `public, max-age=31536000, immutable`

### 2. PostgreSQL `EXPLAIN (ANALYZE, BUFFERS)` (Dataset sintético: 60 proyectos, 1 800 tareas, 1 800 eventos, 600 notificaciones)
- `projects_batch_find_by_ids` (25 IDs): `executionTime = 0.468 ms`
- `kanban_tasks_paginated_list` (`page=1, limit=20`): `executionTime = 2.577 ms` (usa `tasks_project_order_idx` + `task_assignees_pkey`)
- `task_activity_history`: `executionTime = 0.034 ms` (usa `task_activity_task_time_idx`)
- `student_review_notifications_cursor_page`: `executionTime = 2.608 ms` (baseline `Seq Scan` sobre 600 filas); con índice candidato `0014` (`internal_notifications_recipient_kind_order_idx`) cambia el plan a `Index Scan` + `Index Only Scan` sobre `membership_active_user`, reduciendo `planningTime` de `9.343 ms` a `2.439 ms`.

### 3. Pruebas de Carga `k6` Locales (`https://127.0.0.1` + `sessionFetch` + PostgreSQL 18)
- `smoke` (2 VUs, 15s, 294 reqs): `http_req_failed = 0.00%`, `p95 = 2.07 ms`, checks `588/588` (**PASS**)
- `baseline` (10 VUs, 30s, 1 096 reqs): `http_req_failed = 0.00%`, `read p95 = 391.09 ms` (<= 500 ms), `write p95 = 416.37 ms` (<= 800 ms), `public p95 = 16.53 ms`, checks `1 898/1 898` (**PASS**)
- `target` (hasta 50 VUs, 50s, 2 253 reqs): `http_req_failed = 0.00%`, `public p95 = 60.81 ms`, `read p95 = 1 811.50 ms`, `write p95 = 1 892.70 ms`, checks `3 890/3 890` (**0% error; umbral p95 excedido en Node single-process**)
- `spike` (pico 75 VUs, 40s, 1 908 reqs): `http_req_failed = 0.00%`, `public p95 = 56.65 ms`, `read p95 = 1 772.12 ms`, `write p95 = 2 106.06 ms`, checks `3 266/3 266` (**0% error; recuperación completa sin conexiones caídas**)
- **Causa raíz identificada:** En el ejecutor local de un solo proceso Node, `sessionFetch` (propiedad de D09, no modificado aquí) crea un `pg.Pool` e invoca `identity.ready()` (`checkSchema`) por cada petición HTTP autenticada, saturando el event loop a 50–75 VUs. En Cloudflare Workers + Hyperdrive distribuido en múltiples isolates, el pooling ocurre en el edge y la verificación de esquema no debe repetirse por request.

### 4. Resultados k6 Remotos — QA `is488-api-qa.fritz-flores-27.workers.dev`

> Worker versión `0ee24eb2`, commit de runtime `43a11be` (`feature/epic-010-final-integration`). Endpoints públicos (`/api/health` + `/api/openapi.json`) sobre Cloudflare CDN + Hyperdrive. No se contactaron proveedores externos (Google, OpenRouter).

| VUs | Requests | `http_req_failed.value` | Checks (pasa/falla) | p(95) ms | Throughput req/s |
|-----|----------|-------------------------|---------------------|----------|------------------|
| 2   | 288      | 0                       | 576 / 0             | 132.196  | 9.547            |
| 10  | 1 438    | 0                       | 2 876 / 0           | 136.152  | 47.349           |
| 30  | 4 384    | 0                       | 8 768 / 0           | 122.564  | 144.214          |
| 50  | 7 300    | 0                       | 14 600 / 0          | 121.930  | 240.125          |
| 75  | 10 918   | 0                       | 21 836 / 0          | 122.239  | 359.180          |

**Reconciliación:** En cada JSON individual, `http_req_failed` contiene `value: 0`, `passes: 0`, `fails` igual al número de requests y `thresholds["rate<0.01"]: false`; la duración pública tiene p95 menor que 250 ms y `thresholds["p(95)<=250"]: false`. En el formato antiguo de `--summary-export`, el booleano indica si el umbral falló: `false` significa que no falló, según [Grafana](https://community.grafana.com/t/summary-export-command/98472). `http_req_failed` es una Rate que cuenta el evento de error: sus `passes` son cero errores y sus `fails` son muestras sin ese evento. Los checks tienen cero fallos y el agregado registra `exitCode: 0` y `thresholdsPassed: true`; son resultados coherentes. Los originales se conservan intactos. No consta la versión exacta usada en QA; `k6 version` local muestra 2.4.0 ahora, sin probar que fuera la de entonces. Solo se midieron `/api/health` y `/api/openapi.json`, no rutas autenticadas, y no se repitió carga.

### DNS, HTTPS y CDN — estado verificado

- QA usa el hostname administrado `is488-api-qa.fritz-flores-27.workers.dev` sobre HTTPS; no se verificó ni se declara un dominio DNS personalizado.
- Smoke remoto del cierre: `/api/health` y `/api/openapi.json` respondieron `200` con cabecera `CF-Ray`, confirmando el paso por Cloudflare.
- `/api/health`: `Cache-Control: no-cache, no-store, must-revalidate`; OpenAPI: `public, max-age=300, stale-while-revalidate=60`. Las rutas privadas conservan `no-store` y `Vary: Cookie` según contrato y E2E.
- Consulta HTTPS del 17-12-2026: el HTML respondió `no-cache, must-revalidate` y `CF-Cache-Status: HIT`; el JS versionado `/assets/index-CFIvvPvN.js` respondió `public, max-age=31536000, immutable` y `CF-Cache-Status: HIT`. La resolución DNS del hostname QA devolvió direcciones A y AAAA. Los HIT solo acreditan las respuestas observadas.
- Versión de Worker activa consultada en Cloudflare: `0ee24eb2-140a-496b-8756-05f68dc40590` (versión 12), 100% del tráfico; el historial previo la asocia con `43a11be`. La consulta actual a Cloudflare confirma la versión activa, pero no expone un SHA Git. El diff de `apps/api` y `apps/web` desde `43a11be` hasta `9591d5e` es vacío; no se redesplegó ni se repitió smoke porque no hay diferencia funcional.

### Diagnóstico de CD y comparación posterior al PR #21

- GitHub reporta `main` en `101c6c5e` y la rama en `9591d5e`. Los dos commits posteriores al merge (`a354c89`, `9591d5e`) solo modifican `HANDOFF.md`, esta matriz y `docs/CONTINUITY.md`; la aplicación no tiene diferencias.
- Runs 23–26, 28 y 29 registran `push` a `feature/epic-010-final-integration`, pese a que `.github/workflows/cd.yml` solo declara pushes a `main` y `workflow_dispatch`. Cada run muestra cero jobs; la consulta de logs devuelve 404 y no hay datos de uso. La discrepancia no permite confirmar de qué definición/ref de workflow procedieron.
- Defecto estático separado: `steps.if` consulta `secrets.MIGRATION_DATABASE_URL`, aunque `secrets` no es contexto permitido para una condición de step. Esto requiere corrección autorizada, pero no demuestra ser la causa de los seis runs. No se cambió el workflow en esta actualización documental.
- La consulta de PR abiertos no encontró uno con esta rama como head y `main` como base. La autenticación de `gh` no está disponible, así que el PR pequeño con estas correcciones documentales no pudo abrirse desde esta sesión. No se hizo push ni merge.

### 5. Comparativa antes/después de optimizaciones (local loopback)

| Métrica | Antes | Después | Mejora |
|---------|-------|---------|--------|
| Baseline read p95 (10 VUs) | 391 ms | 270 ms | −31% |
| Target read p95 (50 VUs)   | 1811 ms | 1174 ms | −35% |
| Spike read p95 (75 VUs)    | 1772 ms | 1338 ms | −24% |
| Errores HTTP                | 0%    | 0%      | —      |

Optimizaciones aplicadas: `groupReads` (transacción de lectura agrupada por request), join inline de `task_assignees` (N+1 fix), `findOrCreateDefaultBoard` sin write redundante, Pool `max=1` por request en Workers.

### 6. Qué Resta Únicamente para Cierre Final (Nivel E)
1. Abrir un PR pequeño `feature/epic-010-final-integration` → `main` con las correcciones documentales; no fue posible abrirlo sin autenticación de GitHub CLI.
2. Corregir el contexto inválido de `steps.if` y seguir investigando el origen de los runs CD mediante una fuente de logs o eventos que permita atribuirlos; no se afirma una causa específica.
3. Preservar los resultados k6 originales y distinguir los umbrales públicos aprobados de una futura prueba autenticada representativa.
4. QA permanece en la versión verificada; no se desplegó producción ni se aplicó `0014`.
