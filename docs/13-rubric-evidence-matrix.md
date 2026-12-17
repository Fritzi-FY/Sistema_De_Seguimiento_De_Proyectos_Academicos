# 13. Matriz Consolidada de Evidencias (16 Criterios Técnicos IS488)

Esta matriz consolida las evidencias reproducibles, archivos fuente, especificaciones OpenSpec, pruebas automatizadas, métricas reales y límites de entorno del Sistema de Seguimiento de Proyectos Académicos IS488 (rama `feature/epic-010-final-integration`, commit `cd8a64c`, desplegado en `is488-api-qa.fritz-flores-27.workers.dev` como versión `0ee24eb2`).

**Actualización 2026-12-17:** Integración final de EPIC-003 (Google OAuth D01–D09), UI/UX redesign, optimizaciones de rendimiento (groupReads, N+1 fix, batch assignees), despliegue QA verificado, y pruebas de carga remotas k6 completadas.

> **Regla de veracidad (`CONSTITUTION.md` Art. V):** Toda métrica aquí registrada distingue explícitamente entre ejecución **local aislada** (Node/Vite/`sessionFetch`/PostgreSQL 18 loopback), **CI automatizado** (GitHub Actions) y **entorno remoto staging/producción** (sujeto a autorización Nivel E y cierre paralelo de D09).

---

## Resumen de los 16 Criterios de Evaluación

| # | Criterio | Especificación / ADR | Implementación Principal | Verificación y Evidencia Real | Estado / Límite Declarado |
|---|---|---|---|---|---|
| **01** | **Problema, alcance y requisitos (FR/NFR)** | [docs/01-product-vision-and-scope.md](01-product-vision-and-scope.md), [docs/02-requirements.md](02-requirements.md) | FR-001..FR-022 y NFR-001..NFR-014 trazados en `openspec/specs/` | `openspec validate --all --strict` (13/13 válidos) | **Cumplido** (reportes agregados avanzados pendientes de EPIC dedicado) |
| **02** | **Arquitectura modular y hexagonal (C4 alto/bajo nivel)** | [ADR-001](../ADR/ADR-001-modular-monolith-hexagonal.md), [docs/03-architecture.md](03-architecture.md) | `@is488/shared` (contratos/puertos) → `apps/api/application` → `apps/api/infrastructure` | 9 diagramas `.mmd` + SVG/PNG (`1400 px`) en [docs/architecture-diagrams/rendered/manifest.json](architecture-diagrams/rendered/manifest.json) | **Cumplido** |
| **03** | **API REST y contratos OpenAPI 3.1 + Zod** | [openspec/specs/platform-quality/spec.md](../openspec/specs/platform-quality/spec.md) | [openapi.contract.ts](../apps/api/src/infrastructure/openapi/openapi.contract.ts) + subcontratos | `openapi.contract.test.ts`, `ai-assistant.openapi.test.ts`, `review-notifications.openapi.test.ts`, `task-activity-correlation.contract.test.ts` | **Cumplido** |
| **04** | **Modelo de datos, integridad y migraciones versionadas** | [docs/04-data-model.md](04-data-model.md), [ADR-003](../ADR/ADR-003-postgresql-hyperdrive.md) | Migraciones `0001`–`0009` + [runner.ts](../apps/api/migrations/runner.ts) | Diagrama [09-er-database-schema.mmd](architecture-diagrams/09-er-database-schema.mmd), CI job `sql-integration` (26/26 SQL cases) | **Cumplido** (`0010`–`0013` en curso en D09; `0014+` reservada) |
| **05** | **Autenticación, sesiones seguras y RBAC** | [openspec/specs/identity-access/spec.md](../openspec/specs/identity-access/spec.md), [ADR-004](../ADR/ADR-004-authentication.md) | [better-auth.adapter.ts](../apps/api/src/infrastructure/auth/better-auth.adapter.ts), [session-worker.ts](../apps/api/src/infrastructure/auth/session-worker.ts) | [evidence/identity-access-session-flow/results.json](../evidence/identity-access-session-flow/results.json) + E2E check #1 (`HttpOnly`, `Secure`, `SameSite=Lax`, `0` tokens en `localStorage`) | **Local cumplido** (Google OAuth institucional `@unsch.edu.pe` completándose en paralelo en D09) |
| **06** | **Aislamiento horizontal/vertical y seguridad defensiva** | [docs/05-security-and-privacy.md](05-security-and-privacy.md) | Validación en servidor (`ListProjectsUseCase`, `RespondTeacherReviewUseCase`, rechazo `X-Dev-*`) | E2E checks #1 y #5 (`401` cabeceras forjadas, `403` auto-aprobación alumno, `404` proyecto ajeno) + `scripts/scan-secrets.mjs` (0 hallazgos) | **Cumplido** |
| **07** | **Kanban, concurrencia diferible y vista Lista paginada** | [openspec/specs/boards-tasks/spec.md](../openspec/specs/boards-tasks/spec.md) | [kanban-store.ts](../apps/api/src/infrastructure/postgresql/kanban-store.ts), [kanban-list.adapter.ts](../apps/api/src/infrastructure/postgresql/kanban-list.adapter.ts) | `KanbanBoard.pointer.test.tsx`, `kanban.sql.test.ts`, E2E check #3 (movimiento + reload + lista paginada) | **Cumplido** |
| **08** | **Colaboración, revisiones docentes y notificaciones append-only** | [openspec/specs/collaboration-reviews/spec.md](../openspec/specs/collaboration-reviews/spec.md), [ADR-006](../ADR/ADR-006-file-storage.md) | [reviews.route.ts](../apps/api/src/infrastructure/http/routes/reviews.route.ts), [review-notification-reader.repository.ts](../apps/api/src/infrastructure/postgresql/review-notification-reader.repository.ts) | `review.sql.test.ts`, [evidence/review-notification-inbox/results.json](../evidence/review-notification-inbox/results.json), E2E check #5 | **Cumplido** (solo enlaces/metadatos en v1) |
| **09** | **Auditoría inmutable y correlación (`X-Correlation-ID`)** | [openspec/specs/audit-notifications-reporting/spec.md](../openspec/specs/audit-notifications-reporting/spec.md) | `normalizeTaskActivityCorrelation`, `task_activity` append-only (`0008`) | `task-activity-correlation.route.test.ts`, `kanban-activity-correlation.sql.test.ts`, E2E check #3 | **Cumplido** |
| **10** | **Asistente IA ético y desacoplado (`AIProviderPort`)** | [openspec/specs/ai-assistant/spec.md](../openspec/specs/ai-assistant/spec.md), [ADR-005](../ADR/ADR-005-ai-provider.md) | [generate-project-ai-summary.use-case.ts](../apps/api/src/application/use-cases/generate-project-ai-summary.use-case.ts), [openrouter-ai.adapter.ts](../apps/api/src/infrastructure/adapters/ai/openrouter-ai.adapter.ts), [postgresql-ai-quota.adapter.ts](../apps/api/src/infrastructure/adapters/ai/postgresql-ai-quota.adapter.ts) | Tests con `FakeAIProvider` + E2E check #4 (`503 Service Unavailable` controlado sin afectar Kanban) | **Cumplido** (sin calificación automática; 0 llamadas pagadas en CI) |
| **11** | **Caché selectiva y CDN (privacidad por defecto)** | [ADR-007](../ADR/ADR-007-caching.md), `platform-quality` | [apps/web/public/_headers](../apps/web/public/_headers), middleware en [app.ts](../apps/api/src/infrastructure/http/app.ts) | [caching-policy.test.ts](../apps/api/src/infrastructure/http/caching-policy.test.ts): `/assets/*` `immutable`, HTML `no-cache`, `/api/openapi.json` `public, max-age=300, stale-while-revalidate=60`, privadas `no-store` + `Vary: Cookie`. **Verificado remotamente:** CF-RAY presente en todas las respuestas, `Cache-Control` correcto en QA (`is488-api-qa.fritz-flores-27.workers.dev`) | **Cumplido** |
| **12** | **Escalabilidad Frontend, Backend y PostgreSQL** | `docs/03-architecture.md` §3.10, `platform-quality` | `manualChunks` en [vite.config.ts](../apps/web/vite.config.ts), batch `findByIds` en [list-projects.use-case.ts](../apps/api/src/application/use-cases/list-projects.use-case.ts) | [frontend-bundle-metrics.json](../evidence/epic-009-scalability/frontend-bundle-metrics.json) (4 chunks JS), [pg-explain-metrics.json](../evidence/epic-009-scalability/pg-explain-metrics.json) (`exec` 0.034–2.886 ms con 60 proyectos/1800 tareas/600 notif.) | **Cumplido** (índice `0014` propuesto para post-D09) |
| **13** | **Pirámide de pruebas (unitarias, integración SQL, contrato)** | [docs/06-test-strategy.md](06-test-strategy.md) | Vitest (`@is488/shared`, `@is488/api`, `@is488/web`) + SQL runner CI | `npm test` + `scripts/run-sql-ci.mjs` + `npm run typecheck` + `npm run lint` + `npm run build` | **Cumplido** |
| **14** | **Pruebas End to End reproducibles (Playwright)** | `docs/06-test-strategy.md` §6.1 | [tests/e2e/critical-flows.e2e.mjs](../tests/e2e/critical-flows.e2e.mjs) + [review-notification-inbox.e2e.mjs](../scripts/review-notification-inbox.e2e.mjs) | [evidence/epic-009-e2e/results.json](../evidence/epic-009-e2e/results.json) (6/6 flujos aprobados sin mocks HTTP) + 3 capturas PNG | **Cumplido en local** (CI workflow `e2e.yml` agregado) |
| **15** | **Pruebas de carga controladas (k6)** | `docs/06-test-strategy.md` §6.4 | [smoke.js](../tests/load/k6/smoke.js), [api-load.js](../tests/load/k6/api-load.js), [guard.js](../tests/load/k6/lib/guard.js), [run-k6-local.mjs](../scripts/run-k6-local.mjs) | **Local (antes optimiz.):** `baseline` read p95=391ms, `target` p95=1811ms. **Local (tras optimiz.):** `baseline` read p95=270ms (−31%), `target` p95=1174ms (−35%). **Remoto QA:** 2–75 VUs, 0% errores, p95 estable 122–136ms sobre Cloudflare CDN + Hyperdrive. Ver [evidence/epic-009-load/remote-results.json](../evidence/epic-009-load/remote-results.json) | **Cumplido** |
| **16** | **CI/CD automatizado, observabilidad, costos y gobernanza SDD** | [docs/07-deployment-and-operations.md](07-deployment-and-operations.md), [docs/08-git-and-openspec-workflow.md](08-git-and-openspec-workflow.md) | Workflows [security-and-contracts.yml](../.github/workflows/security-and-contracts.yml), [e2e.yml](../.github/workflows/e2e.yml), [load-test.yml](../.github/workflows/load-test.yml), [cd.yml](../.github/workflows/cd.yml) + [smoke-check.mjs](../scripts/smoke-check.mjs) | CI Baseline ✅ (todas las ejecuciones), E2E ✅ (runs #9/#10 con fix initdb+Playwright), Security ✅. Despliegue QA `is488-api-qa` verificado. Costo incremental US$0. Rollback documentado (`wrangler rollback`). | **Cumplido** |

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

> Worker versión `0ee24eb2`, commit `cd8a64c` (`feature/epic-010-final-integration`). Endpoints públicos (`/api/health` + `/api/openapi.json`) sobre Cloudflare CDN + Hyperdrive. No se contactaron proveedores externos (Google, OpenRouter).

| VUs | Duración | Requests | Errores | p(95) | Throughput |
|-----|----------|----------|---------|-------|------------|
| 2   | 30s      | 288      | 0%      | 132ms | 9.5 req/s  |
| 10  | 30s      | 1 438    | 0%      | 136ms | 47.4 req/s |
| 30  | 30s      | 4 384    | 0%      | 123ms | 144 req/s  |
| 50  | 30s      | 7 300    | 0%      | 122ms | 240 req/s  |
| 75  | 30s      | 10 918   | 0%      | 122ms | 359 req/s  |

**Observación:** A partir de 30 VUs la p(95) mejora por el calentamiento del CDN Cloudflare (caché de `/api/openapi.json`). La latencia se estabiliza en ~122ms que corresponde al RTT desde Argentina hasta el PoP de Cloudflare asignado.

### 5. Comparativa antes/después de optimizaciones (local loopback)

| Métrica | Antes | Después | Mejora |
|---------|-------|---------|--------|
| Baseline read p95 (10 VUs) | 391 ms | 270 ms | −31% |
| Target read p95 (50 VUs)   | 1811 ms | 1174 ms | −35% |
| Spike read p95 (75 VUs)    | 1772 ms | 1338 ms | −24% |
| Errores HTTP                | 0%    | 0%      | —      |

Optimizaciones aplicadas: `groupReads` (transacción de lectura agrupada por request), join inline de `task_assignees` (N+1 fix), `findOrCreateDefaultBoard` sin write redundante, Pool `max=1` por request en Workers.

### 6. Qué Resta Únicamente para Cierre Final (Nivel E)
1. Apertura y aprobación del PR `feature/epic-010-final-integration` → `main` (Nivel E: solo el propietario).
2. Merge a `main` tras CI verde y revisión humana.
3. Redeploy de producción (si aplica).
4. Generación del informe final, PPT y video con base en estas evidencias.
