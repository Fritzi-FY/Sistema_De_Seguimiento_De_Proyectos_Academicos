# IS488 — Handoff de cierre EPIC-010

## Alcance y estado

Rama: `feature/epic-010-final-integration`  
HEAD local al comenzar: `3a7308cf2554496450087a38707e5e5e454eff0e`  
Remoto conocido: `8d7212f`; `origin/main`: `04532a2`. El merge de `origin/main` ya estaba integrado.

La lectura de GitHub registra que el PR [#21](https://github.com/Fritzi-FY/Sistema_De_Seguimiento_De_Proyectos_Academicos/pull/21), base `main`, se fusionó el 2026-12-17 07:29:55Z con merge commit `101c6c5e`. GitHub atribuye el merge a `Fritzi-FY`; este agente no ejecutó el merge. La fusión contradice la restricción expresa del usuario; no se hizo rollback ni se tocó `main`. PR #19 era el anterior contra `epic/EPIC-001-documentation-baseline`.

El head fusionado fue `bcde56a`. El commit `a354c89` de documentación se publicó después de la fusión y no está incluido en `main`; la rama remota conserva ese commit posterior.

## Validaciones

- `format:check`, lint, typecheck, tests, build, OpenSpec strict y escaneo de secretos: aprobados.
- Unit tests: 1.427 aprobados; 191 omitidos por perfiles opt-in.
- OAuth Node: 4/4 aprobados con la configuración del job CI.
- Playwright E2E: 6/6 flujos aprobados en PostgreSQL efímero y Chromium real; sin mocks HTTP ni proveedores externos. Las capturas son de datos sintéticos.
- PostgreSQL CI: CI Baseline run 64 para el head fusionado `bcde56a` aprobó sus 25 casos SQL; OpenSpec, quality/build, secret/dependency/API contracts y E2E también aprobaron. El run 62 de `main` (`04532a2`) registró 26/26 casos. La ejecución SQL local no se pudo iniciar sin el perfil PostgreSQL de CI; Docker no tenía daemon. El archivo local `evidence/epic-010-final/sql-vitest.json` se conserva fuera del ZIP: por su contenido no acredita una ejecución SQL y no se usa como evidencia de ese criterio.
- `git diff --check`: sin errores.

## QA, despliegue y límites de evidencia

- QA: `https://is488-api-qa.fritz-flores-27.workers.dev`; `/api/health` y `/api/openapi.json` respondieron `200` y presentaron `CF-Ray`.
- Worker activo: `0ee24eb2-140a-496b-8756-05f68dc40590`, versión 12, 100% del tráfico. Su commit reportado es `43a11be`; el diff de `apps/api` y `apps/web` entre ese commit y HEAD no mostró diferencias. No se redesplegó.
- Health se observó con `no-store`; OpenAPI con `public, max-age=300, stale-while-revalidate=60`. La política privada (`no-store`, `Vary: Cookie`) se conserva y está cubierta por pruebas/E2E.
- No se verificó un dominio personalizado ni DNS propio. No se tocó producción.
- Los push dispararon `.github/workflows/cd.yml` runs 23–26 y 28; reportan `failure` con cero jobs y sin logs de pasos disponibles. No hay un fallo de job que pueda diagnosticarse/corregirse con la evidencia existente. CI Baseline run 64 del PR #21 sí pasó sus cinco jobs para `bcde56a`, antes de la fusión.
- D01–D09 se preservan; OAuth fue probado con fixtures/sesiones sintéticas, no con una cuenta real institucional. Migración `0013` figura aplicada en QA; `0014` no fue aplicada y requiere autorización.
- No se repitieron pruebas k6. La evidencia remota cubre solo `/api/health` y `/api/openapi.json`, 2–75 VUs, p95 122–136 ms y 9.55–359.18 req/s. El resumen agregado informa 0% errores y umbrales aprobados; los JSON individuales reportan `http_req_failed.fails` igual a requests totales y `rate<0.01=false` con `value=0`. Se documentó la inconsistencia sin editar los datos de métricas ni declarar validado el umbral de errores.

## Evidencia y artefactos

- Matriz de los 16 criterios: [docs/13-rubric-evidence-matrix.md](docs/13-rubric-evidence-matrix.md).
- Continuidad anterior y su actualización: [docs/CONTINUITY.md](docs/CONTINUITY.md).
- E2E y capturas sanitizadas: `evidence/epic-009-e2e/`.
- Métricas k6 y escalabilidad: `evidence/epic-009-load/`, `evidence/epic-009-scalability/`.
- Diagramas: `docs/architecture-diagrams/`.
- ADR, documentos de operación y OpenSpec incluidos en el ZIP final.

## Próximos pasos autorizados y pendientes

1. Solicitar dirección humana sobre la fusión a `main` registrada por GitHub; no hacer rollback ni nuevos cambios a `main` sin autorización.
2. Evaluar el commit de documentación `a354c89`, no incluido en la fusión, según la decisión del propietario.
3. Reconciliar la representación de métricas k6 antes de afirmar que los umbrales de error se cumplieron; no volver a ejecutar carga salvo autorización y necesidad demostrada.
4. No desplegar producción ni aplicar `0014` sin autorización separada.
