# Borrador de PR: entrega final del producto y CD QA

**Destino:** `feature/epic-010-final-integration` → `main`

**Commit propuesto:** `feat: complete final product delivery`

La sesión se revalida sin desmontar la vista durante cambios de foco; las pantallas académicas muestran nombres y permiten incorporar colaboradores autorizados por correo institucional. La cuenta presenta el estado de vinculación Google. El Worker recibe explícitamente la configuración de OpenRouter y restringe el modelo y precio a opciones gratuitas. El workflow candidato de QA exige revisión, checks y ambiente protegido, y registra el SHA, la huella del bundle y la versión desplegada.

## Evidencia local

- Suite general: 1.433 pruebas aprobadas; 184 casos SQL adicionales no ejecutados. PostgreSQL aislado para proyectos y membresías: 7/7.
- [E2E con PostgreSQL y Edge](../evidence/epic-010-final-d-local-1797498947605/results.json): sesión, cuenta, participantes, filtro por nombre, permisos y degradación del asistente.
- OAuth sintético: cinco pruebas Node de estado y OIDC genérico y nueve pruebas de composición, vinculación y activación afectadas; el token falsificado no creó sesión ni modificó identidades. El test original de caracterización del proveedor integrado de Better Auth falló y sigue intacto; la composición de la aplicación utiliza `genericOAuth`.
- `format:check`, lint, typecheck, build, escaneo textual ampliado, actionlint y OpenSpec estricto pasaron según [HANDOFF.md](../HANDOFF.md). El análisis textual del ZIP anterior no cubre sus 21 archivos binarios.

## Pendiente antes de integrar y entregar

- Revisión independiente de otra persona y checks obligatorios de GitHub para el SHA del PR. No hay aún PR ni resultado de CI para estos cambios.
- Protección de `main`, environment `qa` y credenciales de Cloudflare conforme a [la propuesta](14-propuesta-github-qa.md).
- Tras superar las compuertas, despliegue QA con huella, versión y smoke verificables; aceptación real institucional y de OpenRouter gratuito; carga autenticada controlada; capturas remotas y regeneración del ZIP.
- No se aplica la migración 0014 ni se toca producción. OpenSpec no se archiva hasta completar sus condiciones.

La integración y el despliegue no están demostrados por las pruebas locales. Ante un fallo de CI o de las compuertas de seguridad, mantener el PR sin integrar y registrar la causa conforme a `AGENTS.md`.
