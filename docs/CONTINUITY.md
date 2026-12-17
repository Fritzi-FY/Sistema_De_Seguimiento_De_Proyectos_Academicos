# Documento de Continuidad — IS488 Integración Final

**Última actualización:** 2026-12-17  
**Estado:** PR #21 fusionado por GitHub; cierre técnico verificado con observaciones documentales/CD/k6 aún reportadas.
**Rama activa:** `feature/epic-010-final-integration`  
**Worktree:** `.local-dev/worktrees/final-integration`

> **Actualización de cierre:** Esta sección prevalece sobre las notas históricas posteriores de este documento. La rama revisada está en `9591d5e`; GitHub reporta `main` en `101c6c5e`. PR #21 se fusionó por GitHub el 2026-12-17 07:29:55Z; este agente no realizó el merge ni el rollback. Los commits `a354c89` y `9591d5e` posteriores al merge son solo documentales; el código API/web no difiere del head fusionado. Las validaciones técnicas aprobadas constan en el HANDOFF. QA mantiene el Worker `0ee24eb2-140a-496b-8756-05f68dc40590` al 100%; el registro previo lo asocia con `43a11be`, y no hay cambios funcionales posteriores que justifiquen redespliegue o smoke repetido. No aplicar `0014` ni tocar producción.
>
> GitHub registra PR [#21](https://github.com/Fritzi-FY/Sistema_De_Seguimiento_De_Proyectos_Academicos/pull/21) fusionado el 2026-12-17 07:29:55Z, merge commit `101c6c5e`. CI Baseline run 64 aprobó el head fusionado `bcde56a`. CD runs 23–26, 28 y 29 terminan `failure` con cero jobs; los registros `push` en la rama feature no coinciden con los filtros actuales de `cd.yml`, y un `steps.if` usa el contexto no permitido `secrets`. No hay logs que demuestren la causa histórica. En el formato antiguo de resumen k6, `false` indica que el threshold no falló; los flags concuerdan con las métricas y el agregado. La versión exacta de esas ejecuciones no consta y solo se probaron endpoints públicos. No se repitió carga. El detalle está en [HANDOFF.md](../HANDOFF.md) y [docs/13-rubric-evidence-matrix.md](./13-rubric-evidence-matrix.md).
>
> El resto de este documento conserva el contexto histórico anterior y no representa el estado actual salvo que coincida con esta actualización.

> **Comprobaciones adicionales:** El 17-12-2026 se confirmó `main` remoto en `101c6c5e`, y QA respondió por HTTPS. HTML y un JS versionado devolvieron `CF-Cache-Status: HIT`; health devolvió `no-store`. Playwright inspeccionó el acceso público y sus temas a 390 px, sin desbordamiento horizontal; las capturas están en `evidence/epic-010-final/`. Faltan sesiones autorizadas para revisar módulos privados. El CD actual no despliega al hacer push y no selecciona la configuración separada `wrangler.qa.jsonc`. `gh` carece de sesión y no se verificaron secretos o protecciones de entornos. Se conserva el ZIP previo sin actualizar. Más detalle en [HANDOFF.md](../HANDOFF.md).

---

## 1. Estado efectivo del sistema

### Ramas y worktrees

| Worktree | Rama | Estado |
|---|---|---|
| `.local-dev/worktrees/final-integration` | `feature/epic-010-final-integration` | ✅ Limpio, remote actualizado |
| `.local-dev/worktrees/archive-list-student-review-notifications` | `feature/epic-009-quality-hardening` | ✅ Limpio, remote actualizado |
| `.local-dev/worktrees/identity-google` | `feature/epic-003-google-institutional` | ✅ Limpio, remote actualizado |
| `.` (workspace principal) | `feature/ui-ux-redesign` | ⚠️ Cambios sin commit (artefactos de agente, ya integrados en epic-010) |

### Commits recientes en epic-010 (en orden)

```
be8c702  fix(deps): update hono to 4.13.27 and zod to 4.6.7 to address CVEs
378154e  fix(ci): run E2E on ubuntu-latest with postgresql-18 package
5569649  perf(api): group read transaction, batch assignees, skip redundant board init
d8ff281  feat(web): integrate UI/UX redesign with Google D09 and stale-401 session gate
6a31deb  merge: integrate feature/epic-009-quality-hardening
5d67e6b  merge: integrate feature/epic-003-google-institutional
```

---

## 2. PRIORIDAD 1 — Fix E2E CI: COMPLETADO ✅

**Problema:** `e2e.yml` usaba `container: postgres:18`, que ejecuta el runner como root. `initdb` rechaza ejecutarse como root → `AssertionError: initdb failed` en línea 123 del test.

**Solución aplicada:**  
- Reemplazado `container: postgres:18` por `runs-on: ubuntu-latest` + `apt-get install postgresql-18`.
- `IS488_PG_BIN=/usr/lib/postgresql/18/bin` apunta al binario instalado.
- Aplicado en **ambas** ramas: `epic-009` (PR #18) y `epic-010`.

**CI PR #18:** Ejecutando al momento de escritura (nuevas ejecuciones disparadas).

---

## 3. PRIORIDAD 2 — Optimizaciones del agente anterior: RECUPERADAS Y COMMITADAS ✅

Los cambios estaban sin commit en el worktree `final-integration`. Verificados, aprobados y commiteados:

| Archivo | Cambio | Juicio de seguridad |
|---|---|---|
| `session.ts` | `groupReads`: transacción read agrupada por request | ✅ Seguro — una conexión por request, compatible con Workers lifecycle |
| `app.ts` | Activa `groupReads` en GET; propaga `X-Correlation-ID` | ✅ Seguro |
| `kanban-list.adapter.ts` | Inline join de `task_assignees` (N+1 fix) | ✅ Seguro |
| `kanban.repositories.ts` | Evita `mutate` si el board ya existe | ✅ Seguro |
| `better-auth.adapter.ts` | `validateSchema: false` solo en rutas no-auth | ✅ Seguro — `checkSchema` se mantiene para rutas auth |
| `session-worker.ts` | Pool por request `max=1`; `needsAuthSchema` lógico | ✅ Seguro |

**Resultados de rendimiento (local, antes vs después):**

| Perfil | p95 antes | p95 después | Mejora |
|---|---|---|---|
| Baseline read (10 VU) | 391 ms | 270 ms | −31% |
| Target read (50 VU) | 1811 ms | 1174 ms | −35% |
| Spike read (75 VU) | 1772 ms | 1338 ms | −24% |
| Errores HTTP | 0% | 0% | — |

---

## 4. PRIORIDAD 2b — Seguridad de dependencias: PARCIALMENTE RESUELTA ✅

**Actualizaciones aplicadas:**
- `hono` 4.13.13 → **4.13.27** (elimina 4 CVEs moderados)
- `zod` 4.6.5 → **4.6.7** (elimina CVE alto de memory exhaustion)

**Vulnerabilidades restantes (7, solo dev-tools):**
- `vitest`, `tinypool`, `@vitest/mocker`, `vite-node`, `esbuild`, `vite`, `ws`
- Todas requieren `--force` (vitest v5, vite v8) — breaking change
- **Ninguna se empaqueta en el Worker de producción**
- Acción: documentar como deuda técnica, no bloquea entrega

---

## 5. Formato y calidad de código

- `format:check`: ✅ All matched files use Prettier code style
- `lint`: ✅ Sin errores
- `typecheck`: ✅ Sin errores (shared, api, web)
- `npm test`: ✅ 401 tests passed (44 test files)
- `build`: ✅ 1747 modules transformed, assets generados

---

## 6. PRs abiertos

| PR | Rama | Estado |
|---|---|---|
| #17 | `feature/epic-003-google-institutional` | Abierto — Google OAuth D01-D09 |
| #18 | `feature/epic-009-quality-hardening` | Abierto — CI corriendo con fix E2E |
| (pendiente) | `feature/epic-010-final-integration` | Pendiente de abrir → PR de integración final |

---

## 7. Tareas pendientes ordenadas por prioridad

### INMEDIATAS

- [~] **CI del PR #18** — CI Baseline ✅, Security ✅, E2E requiere aprobación manual del propietario (commits de Copilot bot requieren autorización GitHub)
- [ ] **Abrir PR de epic-010** hacia `main` — rama `feature/epic-010-final-integration` lista
- [x] **CI Baseline de epic-010** — ✅ todas las ejecuciones pasan

### ACCIÓN REQUERIDA DEL PROPIETARIO

1. En GitHub PR #18: aprobar ejecución de workflows pendientes (E2E #7 y #9 — "Action required")
2. Abrir PR: `feature/epic-010-final-integration` → `main` en GitHub
3. Aprobar ejecución de workflows del nuevo PR de epic-010

### PRIORIDAD 3 — Integración final

- [x] Integrado epic-003 (Google OAuth) en epic-010
- [x] Integrado epic-009 (quality hardening) en epic-010
- [x] Integrado UI/UX redesign en epic-010
- [ ] Verificar que epic-010 no tiene conflictos con main actual

### PRIORIDAD 4 — Validaciones finales (sobre epic-010)

- [x] format:check ✅
- [x] lint ✅
- [x] typecheck ✅
- [x] npm test ✅ (401 tests)
- [ ] Pruebas SQL aisladas (`run-sql-ci.mjs`)
- [ ] Pruebas OAuth Node
- [ ] Build ✅ (ya ejecutado)
- [ ] OpenSpec validate strict
- [ ] Escaneo de secretos

### PRIORIDAD 5 — Despliegue QA

- [ ] Redesplegar `is488-api-qa.fritz-flores-27.workers.dev`
- [ ] Smoke test post-deploy
- [ ] k6 remoto progresivo (1→10→30→50 VU)

### PRIORIDAD 6 — Entregable final

- [ ] Actualizar `docs/13-rubric-evidence-matrix.md`
- [ ] Preparar `IS488_Entrega_Final_Evidencias.zip`

---

## 8. Información de infraestructura QA

- Worker: `is488-api-qa` → `https://is488-api-qa.fritz-flores-27.workers.dev`
- Neon: proyecto `is488-postgresql-spike`, rama `qa`, base `is488_qa`
- Hyperdrive: `is488-neon-qa` (caché deshabilitada)
- Secretos `AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`: ya configurados en Cloudflare
- Migraciones 0001–0013: aplicadas en Neon QA

---

## 9. Configuración de despliegue

```bash
# Desde .local-dev/worktrees/final-integration/apps/api
wrangler deploy --env qa
```

Requiere `CLOUDFLARE_API_TOKEN` configurado localmente o como secreto de GitHub.

---

## 10. Notas de arquitectura y seguridad

- `validateSchema` en BetterAuth se desactiva únicamente para rutas `/api/auth/me` y `/api/auth/sign-out`. Todas las demás rutas de auth mantienen validación completa.
- `groupReads` crea UNA transacción por request GET, no reutiliza conexión entre requests.
- Pool `max=1` es correcto para Workers: cada request es una invocación independiente sin estado compartido.
- Garantías D01–D09 preservadas: PKCE, nonce, OIDC, dominio `unsch.edu.pe`, `email_verified`, `hd`, identidad estable, roles internos, sesión 8h, cookies seguras, CSRF.
- Migración 0014: sin autorización de aplicación. Evaluar beneficio antes de proponer.
