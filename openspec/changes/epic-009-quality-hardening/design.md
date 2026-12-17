# Diseño Técnico: EPIC-009 / EPIC-010 — Calidad, Caché/CDN, Escalabilidad, k6, E2E, CI/CD y Evidencias

## 1. Contexto y Restricciones de Coordinación

Este cambio consolida los requisitos técnicos no funcionales y operativos de entrega (EPIC-009 / EPIC-010) manteniendo aislamiento estricto frente a dos flujos activos en paralelo:

1. **D09 (`identity-google` en `feature/epic-003-google-institutional`):** Modifica `.github/workflows/ci.yml`, `apps/api/migrations/sql/0010`–`0013`, `session-worker.ts`, `better-auth.adapter.ts` y `SessionGate.tsx`.
   - **Regla de diseño:** Ninguna tarea de este cambio edita esos archivos. Los nuevos pipelines se crean como archivos workflow independientes (`.github/workflows/security-and-contracts.yml`, `e2e.yml`, `load-test.yml`, `cd.yml`). Cualquier migración SQL nueva de índices se documenta/prepara para numeración `0014+` posterior al merge de D09, o se verifica en ambiente aislado de análisis sin alterar `manifest.json` de `0010`–`0013`.
2. **Rediseño UI/UX (`feature/ui-ux-redesign`):** Posee cambios locales en `apps/web/src/components/*`.
   - **Regla de diseño:** Este cambio opera exclusivamente en el worktree limpio `.local-dev/worktrees/archive-list-student-review-notifications` sobre la rama `feature/epic-009-quality-hardening` (base `main` `510a0fa`), evitando editar componentes visuales de `apps/web/src/components/` salvo que sea estrictamente indispensable y documentado.

---

## 2. Caché Selectiva y CDN (ADR-007)

### 2.1 Política por clase de recurso

| Recurso | Audiencia | Cabecera objetivo | Justificación |
|---|---|---|---|
| `/assets/*` (JS/CSS con hash Vite) | Pública CDN + navegador | `public, max-age=31536000, immutable` | Contenido inmutable identificado por hash criptográfico de Vite. |
| `/`, `/index.html` | Pública revalidable | `no-cache, must-revalidate` | Evita servir HTML apuntando a chunks obsoletos tras un despliegue. |
| `GET /api/openapi.json` | Pública no sensible | `public, max-age=300, stale-while-revalidate=60` | Contrato técnico determinista sin datos de usuario ni secretos. |
| `GET /api/health` | Diagnóstico | `no-cache, no-store, must-revalidate` | Estado vivo del runtime; ya implementado y probado. |
| `/api/projects*`, `/api/review-notifications`, `/api/auth/*`, `/api/*/ai/*` | Privada autenticada | `no-store` / `private, no-store` + `Vary: Cookie` | Impide almacenamiento en caché compartida CDN y fugas entre usuarios (ADR-007). |

### 2.2 Implementación prevista
- Crear `apps/web/public/_headers` para Cloudflare Static Assets / Pages (formato estándar `_headers` de Cloudflare).
- En `apps/api/src/infrastructure/http/app.ts`:
  - Añadir middleware defensivo que asegure `Vary: Cookie` en respuestas `/api/*` privadas (respetando exactamente los valores `'no-store'` o `'no-cache, no-store, must-revalidate'` que ya verifican las pruebas contractuales existentes).
  - En `GET /api/openapi.json`, emitir `Cache-Control: public, max-age=300, stale-while-revalidate=60`.
  - Mantener intacto `session-worker.ts` (propiedad de D09).
- Añadir pruebas unitarias/integración en `apps/api/src/infrastructure/http/caching-policy.test.ts` comprobando que ninguna ruta privada emite `public` ni `s-maxage`, que todas emiten `no-store` y `Vary: Cookie`, y que `/api/openapi.json` emite la política pública acotada.

---

## 3. Pruebas de Carga Controladas con k6

### 3.1 Diseño de escenarios (`tests/load/k6/`)
Conforme a `docs/06-test-strategy.md` §6.4:

| Perfil | VUs | Duración | Uso |
|---|---|---|---|
| `smoke` | 1–2 VUs | 1–2 min | Validación rápida de conectividad, sesión y rutas sin errores. |
| `baseline` | 10 VUs | 5 min | Línea base estable de lecturas/escrituras mixtas. |
| `target` | Ramp-up 10 → 50 VUs | 10 min (o modo acotado parametrizado para verificación local rápida manteniendo soporte completo 10m para staging) | Carga objetivo del NFR-002 (`p95 <= 500 ms` lecturas ordinarias, error `< 1%`). |
| `spike` | 10 → 75 → 10 VUs | 3 min | Resiliencia ante picos breves y recuperación de conexiones. |

### 3.2 Mezcla de tráfico y guardas de seguridad
- **Endpoints cubiertos:**
  - Públicos: `GET /api/health`, `GET /api/openapi.json`.
  - Lecturas autenticadas (75%): `GET /api/projects`, `GET /api/projects/:id/board`, `GET /api/projects/:id/tasks?page=1&limit=20`, `GET /api/review-notifications`.
  - Escrituras controladas (25%): `POST /api/projects/:id/tasks` y `PATCH /api/projects/:id/tasks/:taskId` sobre tareas sintéticas dedicadas con `X-Correlation-ID` UUID válido.
- **Guardas estrictas en `tests/load/k6/lib/guard.js` y `scripts/run-k6-local.mjs`:**
  - Rechazar ejecución si `BASE_URL` apunta a dominios de producción prohibidos (`IS488_ALLOW_LOAD_TARGET` obligatorio para URLs no-loopback) o contiene `accounts.google.com` / `openrouter.ai`.
  - Nunca invocar rutas de Google OAuth ni `/api/projects/:id/ai/analysis` con proveedor real.
  - Umbrales declarados en `thresholds`:
    - `http_req_failed: ['rate<0.01']`
    - `'http_req_duration{kind:read}': ['p(95)<=500']`
    - `'http_req_duration{kind:public}': ['p(95)<=250']`

### 3.3 Ejecución local reproducible vs staging remoto
- `scripts/run-k6-local.mjs` inicia un clúster/base PostgreSQL temporal o aislado, aplica migraciones `0001`–`0009`, provisiona usuarios y proyectos sintéticos en el Worker local (Wrangler/Node HTTPS o HTTP loopback), ejecuta `k6 run --summary-export=...` y limpia recursos temporales conservando el JSON/Markdown de métricas en `evidence/epic-009-load/`.
- **Distinción obligatoria de evidencia:** Los resultados locales miden el sistema sobre loopback/PostgreSQL local y **no sustituyen** métricas de red/CDN/Hyperdrive en staging remoto; cualquier corrida remota requiere URL de staging y autorización Nivel E independiente.

---

## 4. Pruebas End to End Consolidadas (`tests/e2e/`)

- Reutilizar el patrón probado en `scripts/review-notification-inbox.e2e.mjs` (Playwright 1.62.1 + Chromium local `chromium-1228` + Vite middleware + `sessionFetch` + PostgreSQL aislado, **cero mocks HTTP**).
- **Incidente de CI observado:** El job `Consolidated Playwright E2E (PostgreSQL 18 + Workerd/SessionFetch)` falló en `pg_ctl start` con `could not start server` en los commits `e798590` y `b7d57af`. En la segunda ejecución, la instalación de Chromium y la compilación sí finalizaron; el mismo error permaneció en el paso de E2E. Los logs de Actions no incluyen el contenido de `postgres.log`, y el bloque `finally` del test elimina el directorio temporal; por ello la causa interna sigue sin confirmación.
- **Cambio técnico propuesto (pendiente de Nivel D):** Pasar `-k <tempRoot>` en las opciones de `pg_ctl` para que el socket Unix quede en el directorio temporal de datos del test, evitando depender de la ubicación global configurada por el paquete del runner. Al fallar el inicio, leer y adjuntar el contenido de `postgres.log` al error y conservar una copia saneada en la evidencia E2E antes de eliminar el directorio temporal. La ejecución posterior debe confirmar si un socket global no escribible era la causa; si el log muestra otra causa, detenerse y revisar la propuesta antes de ampliar el cambio.
- **Límites de evidencia:** El mensaje `pg_ctl` por sí solo demuestra que el proceso no arrancó, pero no atribuye la causa. El cambio previo de Playwright abordó una inquietud distinta y no debe presentarse como solución de este fallo. No se modificarán permisos globales del runner, servicios externos ni versiones de PostgreSQL para ocultar el error.
- Organizar `tests/e2e/critical-flows.e2e.mjs` con casos independientes y aserciones reales en DOM, cookies, respuestas HTTP y SQL:
  1. Autenticación Better Auth (correo verificado + contraseña sintética), cookie `HttpOnly`/`Secure`/`SameSite=Lax`, `localStorage.length === 0`, rechazo de `X-Dev-*` en modo sesión.
  2. Aislamiento horizontal y vertical: usuario B no ve proyecto de usuario A (`404`); docente no asignado no puede responder revisión; logout revoca sesión.
  3. Flujo Kanban completo: crear proyecto → abrir tablero → crear tarea → editar/asignar → mover entre columnas → verificar vista Lista paginada y filtros → recargar página y confirmar persistencia en PostgreSQL.
  4. Revisión docente y notificaciones: alumno solicita revisión → docente aprueba / solicita cambios → alumno verifica bandeja paginada por cursor.
  5. Auditoría: historial de actividad muestra eventos `CREATED`/`MOVED` sin secretos.
  6. Degradación controlada de IA: sin `OPENROUTER_API_KEY`, el asistente responde estado controlado `503` y el tablero Kanban sigue operativo.
- La suite y su workflow se consideran validados únicamente después de que el paso `Run consolidated E2E critical flows` termine exitosamente con PostgreSQL 18 efímero; que `npm ci`, la descarga de Chromium y el build pasen no sustituye esa comprobación.

---

## 5. Escalabilidad (Frontend, Backend y PostgreSQL)

### 5.1 Frontend (`apps/web/vite.config.ts`)
- Configurar `build.rollupOptions.output.manualChunks` para separar `vendor-react` (`react`, `react-dom`), `vendor-dnd` (`@dnd-kit/*`) y `vendor-icons` (`lucide-react`), aprovechando la caché `immutable` en `/assets/*` para evitar re-descargar dependencias estables al cambiar lógica de aplicación.

### 5.2 Backend (`packages/shared`, `apps/api`)
- **Eliminación de N+1 en `ListProjectsUseCase`:**
  - Actualmente `ListProjectsUseCase.execute()` ejecuta `Promise.all(memberProjectIds.map(id => projectRepository.findById(id)))`, generando N consultas SQL independientes.
  - Agregar método `findByIds(ids: string[]): Promise<Project[]>` en `ProjectRepositoryPort` (`packages/shared/src/ports/project.port.ts`), `InMemoryProjectRepository` y `PostgresqlProjectRepository` (`WHERE id = ANY($1::uuid[])`). Con ello, N lecturas se reducen a 1 sola consulta SQL indexada por PK.
- **Gestión de conexiones PostgreSQL (`SqlSession` / Pooling):**
  - Evaluar y documentar en `design.md` el comportamiento de `SqlSession` (`new Client` por request vs reutilización de `pg.Pool` acotado en Node/Workers con `max: 5` y timeouts estrictos en `app.ts`, manteniendo una transacción por operación cuando sea requerido y cierre seguro). Tener presente la compatibilidad con `cloudflare:workers` (`nodejs_compat`) e Hyperdrive (donde cada isolate mantiene conexión corta y Hyperdrive realiza el pooling real en el borde).
- **Límites de payload:** Documentar y validar límites de cuerpo en endpoints de creación/edición JSON para evitar abuso de memoria en Worker (128 MB límite en plan Free).

### 5.3 PostgreSQL (`EXPLAIN ANALYZE` y estrategia de índices)
- Ejecutar benchmark SQL sintético (p. ej. 200 proyectos, 2.000 tareas, 1.000 notificaciones, 5.000 eventos `task_activity`) midiendo `EXPLAIN (ANALYZE, BUFFERS)` de:
  1. `PostgresqlTaskListAdapter.listProjectTasks`
  2. `PostgresqlReviewNotificationReader.listAuthorizedForStudent`
  3. `PostgresqlProjectRepository.findByIds`
  4. `PostgresqlTaskActivityRepository.findByTaskId`
- Documentar los índices faltantes detectados (por ejemplo `internal_notifications(recipient_user_id, kind, created_at DESC, id DESC)` y `auth_session("expiresAt")`) para una migración `0014_performance_indexes.sql` coordinada tras el cierre de D09 (`0010`–`0013`), evitando cualquier colisión de numeración o `manifest.json` ahora.

---

## 6. CI/CD Automatizado (`.github/workflows/`)

Cuatro workflows nuevos que no modifican `.github/workflows/ci.yml`:
1. **`security-and-contracts.yml`** (`pull_request` y `push` a `main`):
   - `npm audit --omit=dev --audit-level=high` (reporte de vulnerabilidades).
   - Escaneo determinista de secretos (patrones de API keys, tokens, cadenas `postgres://` con password).
   - Validación automática de contrato OpenAPI y cabeceras `Cache-Control` privadas.
2. **`e2e.yml`** (`pull_request` a `main` y `workflow_dispatch`):
   - Contenedor/servicio `postgres:18`, build de producción (`npm run build`), ejecución de la suite E2E Playwright contra PostgreSQL efímero y carga de artefactos de reporte en caso de fallo/éxito.
3. **`load-test.yml`** (`workflow_dispatch` exclusivamente, con validación de entrada):
   - Exige `target_url` explícita que no sea dominio productivo ni Google/OpenRouter.
   - Ejecuta `k6` en perfil seleccionado (`smoke`, `baseline`, `target`, `spike`) y publica métricas como artefacto.
4. **`cd.yml`** (`push` a `main` o `workflow_dispatch` para `staging`):
   - Ejecuta gates previos, aplica migraciones compatibles (con confirmación explícita/ambiente protegido), despliega Worker + Static Assets mediante `wrangler deploy`, ejecuta smoke checks (`GET /api/health` y `GET /api/openapi.json`), registra commit SHA/fecha en summary y documenta procedimiento de rollback (`wrangler rollback`).

---

## 7. Diagramas de Arquitectura y Consolidación de Evidencias

### 7.1 Diagramas (`docs/architecture-diagrams/`)
- Fuentes Mermaid (`.mmd`) + actualización de `docs/03-architecture.md` y `docs/04-data-model.md` + exportación SVG/PNG reproducible vía `scripts/export-diagrams.mjs` usando Playwright + bundle local/offline (o renderizado reproducible sin llamadas externas si se empaqueta `mermaid` o plantilla verificada):
  - **Alto nivel:**
    1. `01-c4-context.mmd`: Actores (Estudiante, Docente, Admin) y sistemas externos (Google OAuth, OpenRouter, Cloudflare Edge, PostgreSQL, GitHub Actions).
    2. `02-c4-containers.mmd`: React SPA (CDN Static Assets), Cloudflare Worker Hono/Better Auth, Hyperdrive, PostgreSQL, OpenRouter Adapter.
    3. `03-deployment-cdn-topology.mmd`: Flujo DNS/TLS, caché selectiva CDN (`/assets/*` vs `/api/*`), ambientes Local / Staging / Producción y CI/CD.
  - **Bajo nivel:**
    4. `04-c4-components-api.mmd`: Capas hexagonales (`packages/shared` contratos/puertos → `apps/api/application` casos de uso → `apps/api/infrastructure` rutas Hono, OpenAPI, `KanbanSqlStore`, `BetterAuthSessionAdapter`, `OpenRouterAIAdapter`, `PostgresqlAIQuotaAdapter`).
    5. `05-seq-auth-session.mmd`: Flujo sesión Better Auth, cookie `HttpOnly`, rechazo `X-Dev-*` y verificación `auth_role_grants`.
    6. `06-seq-kanban-correlation.mmd`: Mutación Kanban atómica con `SqlSession.transaction`, bloqueos `FOR NO KEY UPDATE`/`FOR SHARE`, índices diferibles y `task_activity` con `X-Correlation-ID`.
    7. `07-seq-reviews-notifications.mmd`: Revisión docente, `teacher_project_assignments`, notificación append-only (`0007`) e inbox paginado por cursor con microsegundos.
    8. `08-seq-ai-quota-degradation.mmd`: Cuota `pg_advisory_xact_lock`/ventana 10 min (`0009`), timeout 8s, truncamiento 10k chars y degradación `503`/`429`.
    9. `09-er-database-schema.mmd`: Modelo ER real correspondiente a migraciones `0001`–`0009`.

### 7.2 Matriz de Evidencias (`docs/13-rubric-evidence-matrix.md`)
Consolidar los 16 criterios técnicos y académicos del proyecto con trazabilidad exacta:
1. Problema, alcance y requisitos (FR/NFR)
2. Arquitectura modular y hexagonal (ADR-001, C4 alto/bajo nivel)
3. Diseño de API REST y contratos OpenAPI 3.1 + Zod
4. Modelo de datos, normalización, integridad y migraciones versionadas (`0001`–`0009`)
5. Autenticación, sesiones seguras y control de acceso RBAC + alcance contextual
6. Aislamiento horizontal/vertical y pruebas de seguridad negativas
7. Flujo Kanban completo, concurrencia diferible y vista Lista paginada
8. Colaboración, revisiones docentes (solo metadatos/enlaces ADR-006) y notificaciones append-only
9. Auditoría inmutable y trazabilidad (`X-Correlation-ID`)
10. Asistente IA ético y desacoplado (`AIProviderPort`, cuotas, degradación `503`/`429`, `FakeAIProvider`)
11. Caché selectiva y CDN (ADR-007, privacidad de datos autenticados)
12. Escalabilidad frontend, backend y PostgreSQL (`EXPLAIN ANALYZE`, batching, chunking)
13. Pirámide de pruebas (unitarias, integración SQL, contrato OpenAPI)
14. Pruebas End to End reproducibles (Playwright contra stack real)
15. Pruebas de carga controladas (k6 con métricas p95, throughput y tasa de error)
16. CI/CD automatizado, observabilidad, control de costos (US$0–10) y gobernanza SDD/Git

*(Nota: si el docente proveyó una numeración literal distinta de 16 ítems, la matriz se ajustará 1:1 en cuanto el usuario la indique).*
