# Tareas de Implementación: EPIC-009 / EPIC-010 — Calidad, Caché/CDN, Escalabilidad, k6, E2E, CI/CD y Evidencias

> **Nota de gobernanza:** Todas las tareas requieren autorización Nivel D explícita antes de iniciar la edición de código o ejecución de pruebas. Ninguna tarea debe tocar archivos en edición por D09 (`identity-google`) ni `feature/ui-ux-redesign`.

## Bloque 1: Caché Selectiva y CDN

- [x] 1.1 Crear `apps/web/public/_headers` definiendo reglas CDN explícitas: `/assets/*` (`public, max-age=31536000, immutable`), `/` y `/index.html` (`no-cache, must-revalidate`) y `/api/*` (`private, no-store`).
  - **Prueba:** Verificación de sintaxis/contenido en build (`dist/_headers` generado por Vite) y prueba automatizada de presencia y directivas.
- [x] 1.2 Actualizar `apps/api/src/infrastructure/http/app.ts` para emitir `Cache-Control: public, max-age=300, stale-while-revalidate=60` en `GET /api/openapi.json` y asegurar `Vary: Cookie` en respuestas `/api/*` autenticadas sin alterar las cabeceras `no-store` existentes.
  - **Prueba:** Nuevo test `apps/api/src/infrastructure/http/caching-policy.test.ts` + ejecución de `npm run test -w @is488/api` sin regresiones en contratos OpenAPI existentes.

## Bloque 2: Escalabilidad Frontend, Backend y PostgreSQL

- [x] 2.1 Configurar `build.rollupOptions.output.manualChunks` en `apps/web/vite.config.ts` (`vendor-react`, `vendor-dnd`, `vendor-icons`) y medir el tamaño real de chunks generados por `npm run build -w @is488/web`.
  - **Prueba:** `npm run build -w @is488/web` exitoso; registro de tamaños JS/CSS en `evidence/epic-009-scalability/frontend-bundle-metrics.json`.
- [x] 2.2 Eliminar consulta N+1 en `ListProjectsUseCase` añadiendo `findByIds(ids: readonly string[])` en `ProjectRepositoryPort` (`packages/shared`), `InMemoryProjectRepository` y `PostgresqlProjectRepository` (`WHERE id = ANY($1::uuid[])`).
  - **Prueba:** Unit tests en `list-projects.use-case.test.ts` (verificando llamada batch en lugar de N `findById`) e integración SQL en `postgresql.sql.test.ts`.
- [x] 2.3 Evaluar estrategia de conexiones `SqlSession` / pooling bajo carga en `apps/api/src/infrastructure/postgresql/` y ejecutar benchmark SQL sintético midiendo `EXPLAIN (ANALYZE, BUFFERS)` en las consultas calientes (`tasks`, `internal_notifications`, `projects`, `task_activity`). Documentar índices recomendados para migración `0014+` post-D09 (sin crear migraciones en conflicto con `0010`–`0013`).
  - **Prueba:** Script reproducible de benchmark SQL contra clúster PostgreSQL local aislado con reporte real en `evidence/epic-009-scalability/pg-explain-metrics.json`.

## Bloque 3: Pruebas de Carga k6 (Local Controlado y Staging Parametrizado)

- [x] 3.1 Implementar librería común y guardas de seguridad en `tests/load/k6/lib/` (`guard.js` rechazando producción/Google/OpenRouter real, helpers de sesión Better Auth sintética y escenarios `smoke`, `baseline`, `target` 50 VUs, `spike` 75 VUs).
  - **Prueba:** Validación sintáctica de scripts con `k6 inspect` / `k6 check` y prueba unitaria de la guarda anti-producción.
- [x] 3.2 Implementar scripts `tests/load/k6/smoke.js` y `tests/load/k6/api-load.js` cubriendo endpoints públicos (`/api/health`, `/api/openapi.json`) y flujos autenticados sintéticos (proyectos, tablero, tareas paginadas, mutación controlada con `X-Correlation-ID` y notificaciones), con umbrales `p95 <= 500 ms` y `http_req_failed < 1%`.
  - **Prueba:** Ejecución real con `k6` vía `scripts/run-k6-local.mjs` contra PostgreSQL local aislado + Worker local (`smoke` y `target` 50 VUs) generando métricas reales en `evidence/epic-009-load/`.
- [ ] 3.3 (Condicional a autorización Nivel E y URL staging confirmada) Ejecutar corrida controlada de k6 contra entorno staging aislado (nunca contra Google ni producción) y registrar métricas reales separadas de las locales.
  - **Prueba:** Reporte JSON/Markdown en `evidence/epic-009-load/staging-summary.json` indicando URL staging, VUs, duración, p95, tasa de error y límites del plan.

## Bloque 4: Pruebas End to End Consolidadas

- [ ] 4.1 Implementar y verificar la suite E2E consolidada en `tests/e2e/critical-flows.e2e.mjs` (Playwright 1.62.1 + Chromium local + Vite + `sessionFetch` + PostgreSQL aislado, 0 mocks HTTP) cubriendo: login/logout y seguridad de cookies, aislamiento horizontal/vertical, proyectos + Kanban + vista Lista paginada + persistencia tras reload, revisiones docentes + notificaciones inbox, historial de auditoría y degradación `503` del asistente IA.
  - **Prueba:** Ejecución real end-to-end contra PostgreSQL efímero local y ejecución exitosa del job de Actions, con reporte JSON/capturas en `evidence/epic-009-e2e/`. Evidencia actual: los runs `49985247903` y `49986325702` fallan en `pg_ctl start`; por tanto, el criterio de verificación no está satisfecho.
- [ ] 4.2 Hacer determinista y diagnosticable el arranque PostgreSQL en `tests/e2e/critical-flows.e2e.mjs`: configurar el socket Unix dentro del directorio temporal del test y adjuntar/conservar el log de PostgreSQL si `pg_ctl start` falla. Tratar el socket global no escribible como hipótesis hasta confirmar el log.
  - **Prueba:** Reproducir el comando E2E en CI con PostgreSQL 18; confirmar que `pg_ctl` arranca con socket aislado y que el job completa todos los flujos. Para una falla persistente, el artefacto debe incluir el error de PostgreSQL sin secretos y la tarea queda pendiente.

## Bloque 5: Pipelines CI/CD Automatizados (Sin Conflicto con `ci.yml`)

- [x] 5.1 Crear `.github/workflows/security-and-contracts.yml` con auditoría de dependencias (`npm audit`), escaneo de patrones de secretos y pruebas de contrato OpenAPI + política de caché.
  - **Prueba:** Validación YAML/act o ejecución local equivalente de los comandos del workflow (`npm audit`, script de escaneo de secretos, tests OpenAPI/caché).
- [ ] 5.2 Crear y verificar `.github/workflows/e2e.yml` ejecutando la suite Playwright consolidada en `ubuntu-latest` contra PostgreSQL 18 efímero.
  - **Prueba:** El build ya finaliza, pero el job `49986325702` sigue fallando en el paso E2E con error de inicio PostgreSQL. Mantener pendiente hasta que un run real posterior complete el test E2E; la validación del build por sí sola no acredita el workflow.
- [x] 5.3 Crear `.github/workflows/load-test.yml` (`workflow_dispatch` manual con guarda de URL staging) y `.github/workflows/cd.yml` (despliegue Wrangler a staging/producción con migraciones explícitas, smoke test post-despliegue y procedimiento de rollback).
  - **Prueba:** Validación sintáctica de workflows y verificación local de script smoke check (`scripts/smoke-check.mjs`) contra Worker local.

## Bloque 6: Diagramas de Arquitectura y Consolidación de Evidencias

- [x] 6.1 Crear fuentes Mermaid (`.mmd`) en `docs/architecture-diagrams/` para diagramas de alto nivel (C4 Contexto, C4 Contenedores, Topología CDN/Despliegue) y bajo nivel (C4 Componentes hexagonales, 4 diagramas de secuencia y Diagrama ER `0001`–`0009`), actualizando `docs/03-architecture.md` y `docs/04-data-model.md`.
  - **Prueba:** Validación visual y renderizado reproducible a SVG/PNG en `docs/architecture-diagrams/rendered/` mediante `scripts/export-diagrams.mjs`.
- [x] 6.2 Crear matriz consolidada de evidencias `docs/13-rubric-evidence-matrix.md` y resumen reproducible en `evidence/epic-009-rubric/` mapeando los 16 criterios del docente a specs, código, comandos ejecutados, métricas reales y límites de entorno.
  - **Prueba:** Verificación de enlaces relativos Markdown, existencia de cada archivo citado y ejecución final de compuertas globales (`openspec validate --all --strict`, `format:check`, `lint`, `typecheck`, `test`, `build`).
