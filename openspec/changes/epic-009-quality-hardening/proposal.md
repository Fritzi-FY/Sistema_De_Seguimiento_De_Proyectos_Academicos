# Propuesta: Endurecimiento de Plataforma, Calidad, Escalabilidad, CI/CD y Evidencias (EPIC-009 / EPIC-010)

## Why

El Sistema de Seguimiento de Proyectos Académicos (IS488) cuenta con sus capacidades funcionales centrales integradas en `main` (`510a0fa`: identidad local/sesiones Better Auth, proyectos y membresías, tableros Kanban y tareas en PostgreSQL, revisiones docentes, notificaciones internas paginadas, correlación de auditoría y asistente de IA con OpenRouter detrás de `AIProviderPort`).

Para completar los requisitos no funcionales y de entrega de la rúbrica de evaluación del curso (mientras D09 concluye Google OAuth institucional en un worktree paralelo aislado), es necesario cerrar de manera verificable los componentes independientes de plataforma, rendimiento, automatización y trazabilidad:

1. **Caché selectiva y CDN:** Diferenciar explícitamente assets estáticos inmutables, HTML de entrada, contrato público OpenAPI y rutas privadas autenticadas, garantizando que ningún dato privado se almacene en caché compartida.
2. **Pruebas de carga k6:** Medir latencia, tasa de error y estabilidad bajo concurrencia progresiva (Smoke, Línea Base, Carga Objetivo 50 VUs y Spike 75 VUs) con datos sintéticos, sin invocar Google ni OpenRouter reales.
3. **Pruebas End to End (E2E):** Consolidar una suite Playwright reproducible de flujos críticos sobre frontend + API + PostgreSQL reales. El job CI `E2E Critical Flows` falló al iniciar PostgreSQL (`pg_ctl: could not start server`) tanto en `e798590` como en la ejecución posterior `b7d57af`; instalar Playwright como dependencia no resolvió el fallo. La evidencia disponible no muestra el error interno porque el test elimina `postgres.log` en su limpieza. Se propone iniciar PostgreSQL con el socket Unix dentro del directorio temporal del test y conservar/incluir el log de PostgreSQL cuando el arranque falle. La hipótesis de un directorio de socket no escribible debe confirmarse en la siguiente ejecución; no se presenta como causa demostrada.
4. **Escalabilidad (Frontend, Backend y PostgreSQL):** Optimizar empaquetado SPA (code splitting), acceso a conexiones/consultas N+1 en backend e indexación/planes `EXPLAIN ANALYZE` en PostgreSQL sin colisionar con las migraciones `0010`–`0013` de D09.
5. **CI/CD automatizado:** Completar pipelines separados para seguridad/contratos, E2E en CI, pruebas de carga controladas en staging y despliegue CD con smoke checks y rollback.
6. **Diagramas de arquitectura de alto y bajo nivel:** Materializar C4 (Contexto, Contenedores, Componentes), secuencias críticas, topología CDN/Hyperdrive y diagrama ER completo, con exportación reproducible a SVG/PNG.
7. **Consolidación de evidencias para los 16 criterios del docente:** Producir una matriz trazable y auditable con métricas reales para la sustentación final (informe, PPT y video).

## What Changes

- **Caché selectiva y CDN:**
  - Definir reglas explícitas `_headers` en `apps/web/public/_headers` para Cloudflare Static Assets (`/assets/*` inmutable, HTML `no-cache, must-revalidate`, `/api/*` `private, no-store`).
  - Configurar cabecera cacheable acotada y segura en `GET /api/openapi.json` (`public, max-age=300, stale-while-revalidate=60`) manteniendo `no-store` / `private, no-store` y `Vary: Cookie` en todas las rutas privadas autenticadas.
  - Añadir pruebas automatizadas de contrato de cabeceras de caché (negativas y positivas).
- **Pruebas de carga k6 (`tests/load/k6/`):**
  - Implementar escenarios modulares (`smoke`, `baseline`, `target`, `spike`) con umbrales `p95 <= 500 ms` en lecturas ordinarias y `http_req_failed < 1%`, usando exclusivamente datos sintéticos y sin tráfico hacia Google ni OpenRouter.
  - Implementar ejecutor reproducible para entorno local aislado (y parametrización segura para staging cuando sea autorizado) con reporte JSON/Markdown de métricas reales.
- **Pruebas End to End (`tests/e2e/`):**
  - Crear suite Playwright consolidada cubriendo autenticación/sesión segura, aislamiento horizontal/vertical, proyectos, Kanban + vista Lista paginada, revisiones docentes + notificaciones, auditoría e indisponibilidad controlada de IA (`503`).
  - Corregir y verificar el arranque del PostgreSQL efímero en CI: fijar el socket Unix bajo el directorio temporal del test y preservar el log de PostgreSQL ante errores de `pg_ctl`, evitando reportes que oculten la causa.
- **Escalabilidad Frontend, Backend y PostgreSQL:**
  - Configurar `manualChunks` en `apps/web/vite.config.ts` para dividir vendors (`react`, `dnd-kit`, iconos) y medir el tamaño real del bundle.
  - Eliminar consultas N+1 en `ListProjectsUseCase` mediante método batch autorizado (`findByIds`), optimizar reutilización de conexiones/pool manteniendo aislamiento por request y documentar límites de payload/tasa.
  - Ejecutar `EXPLAIN (ANALYZE, BUFFERS)` en consultas críticas y preparar diseño de índices compatibles con PostgreSQL (coordinados para migración `0014+` posterior a D09 para evitar colisión con `0010`–`0013`).
- **CI/CD automatizado (`.github/workflows/`):**
  - Agregar workflows independientes (`security-and-contracts.yml`, `e2e.yml`, `load-test.yml`, `cd.yml`) sin modificar `.github/workflows/ci.yml` (en edición por D09).
- **Diagramas de arquitectura (`docs/architecture-diagrams/`):**
  - Crear fuentes Mermaid editables y exportaciones SVG/PNG reproducibles de alto nivel (C4 L1/L2, topología CDN/Hyperdrive/CI-CD) y bajo nivel (C4 L3 hexagonal, 4 diagramas de secuencia, modelo ER `0001`–`0009`).
- **Consolidación de evidencias (`docs/13-rubric-evidence-matrix.md` y `evidence/epic-009-rubric/`):**
  - Construir matriz consolidada de los 16 criterios técnicos y de gestión con enlaces reales a especificaciones, código, pruebas, métricas y límites observados.

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `platform-quality`: detallar política de caché selectiva y CDN (diferenciación entre assets estáticos inmutables, contrato OpenAPI público y datos privados), requisitos reproducibles de carga k6 con datos sintéticos, suite E2E consolidada de flujos críticos, optimizaciones verificables de escalabilidad (frontend/backend/PostgreSQL), pipelines CI/CD separados (seguridad, E2E, carga en staging y CD con smoke check) y trazabilidad de diagramas y evidencias.

## Impact

- **Worktree y rama aislada:** `.local-dev/worktrees/archive-list-student-review-notifications` en rama `feature/epic-009-quality-hardening` (desde `main` `510a0fa`). No toca `.local-dev/worktrees/identity-google` ni `feature/ui-ux-redesign`.
- **Archivos a crear/modificar en Nivel D:**
  - `apps/web/public/_headers`, `apps/web/vite.config.ts`
  - `packages/shared/src/ports/project.port.ts` (adición compatible de lectura batch por IDs) y `apps/api/src/infrastructure/http/app.ts`, `apps/api/src/application/use-cases/list-projects.use-case.ts`, adaptadores en memoria y PostgreSQL.
  - `tests/load/k6/*`, `tests/e2e/*` (incluido el diagnóstico de arranque PostgreSQL), `scripts/run-k6-local.mjs`, `scripts/export-diagrams.mjs`.
  - `.github/workflows/security-and-contracts.yml`, `.github/workflows/e2e.yml`, `.github/workflows/load-test.yml`, `.github/workflows/cd.yml`.
  - `docs/architecture-diagrams/*`, `docs/03-architecture.md`, `docs/04-data-model.md`, `docs/13-rubric-evidence-matrix.md`, `evidence/epic-009-*`.
- **Sin cambios en archivos propios de D09:** No se modifican `.github/workflows/ci.yml`, `apps/api/src/infrastructure/auth/session-worker.ts`, `better-auth.adapter.ts`, `apps/web/src/components/SessionGate.tsx` ni las migraciones `0010`–`0013`.
- **Costo económico:** US$ 0. Reutiliza Chromium/Playwright locales, PostgreSQL 18 local, `GrafanaLabs.k6` local (`winget`, gratuito) y planes gratuitos de GitHub Actions / Cloudflare. La corrección de CI propuesta no añade servicios ni dependencias.
- **Fuera de alcance:** Modificar flujo Google OAuth (D09), rediseño visual `feature/ui-ux-redesign`, pruebas de carga contra producción o Google, y despliegue productivo automático sin autorización Nivel E.

## Authorization

Planificación OpenSpec Nivel C en la rama `feature/epic-009-quality-hardening`, autorizada por el usuario para incorporar el diagnóstico y la propuesta de corrección del fallo E2E. La implementación en código, scripts ejecutables, workflows y pruebas (Nivel D) permanece detenida hasta recibir autorización explícita posterior a la revisión de estos artefactos.
