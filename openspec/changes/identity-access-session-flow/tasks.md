## 1. Decisiones y spike, sin autorización implícita

- [x] 1.1 Decisión humana registrada: cuentas sintéticas preautorizadas por herramienta local, solo correos provisionados, autoridad administrativa explícita del servidor y sesión máxima de 8 horas sin recordarme. No inferir docente por dominio ni apertura de registro público.
- [x] 1.2 Obtener D separado para el incremento exacto y, antes de instalar, permiso para paquete/versión del spike. Better Auth sigue provisional; no fijar ni sustituir biblioteca sin evidencia.
- [x] 1.3 Ensayar con datos sintéticos compatibilidad de biblioteca: Worker, cookies/CSRF, verificación/recuperación, UUID, PostgreSQL/Hyperdrive, sesiones y revocación. Distinguir local, simulado y remoto; detener ante incompatibilidad. Ningún ensayo remoto o credencial se deduce de C.

## 2. Primera vertical local recomendada

- [x] 2.1 Definir contratos Zod/OpenAPI de acceso, usuario actual, cierre y errores; puertos de identidad, sesión, correo, repositorio, reloj y auditoría. Probar UUID, exclusión de secretos y rechazo de roles/UUID seleccionados por cliente.
- [x] 2.2 Preparar migración aditiva 0005 con esquema revisado y ACL mínimas, sin cambiar 0001–0004 ni actores históricos. Probar en PostgreSQL efímero unicidad de identidad/correo, concesiones no editables por runtime, sesión/verificación y fallo atómico. No ejecutar migraciones en bases existentes sin permiso.
- [x] 2.3 Implementar cuentas sintéticas preautorizadas, correo fake explícito y credencial gestionada por biblioteca. Probar login válido/inválido, cuenta sin verificar, token consumido/expirado, recuperación y límites de intentos; fake prohibido en producción.
- [x] 2.4 Implementar sesión persistente/me/logout con cookies y configuración aprobadas. Probar fijación/rotación, recarga y límite absoluto de 8 horas sin renovación, usuario deshabilitado, rol retirado y reutilización tras logout; distinguir revocación no confirmada por fallo de transporte.
- [x] 2.5 Componer middleware de sesión y proteger las rutas privadas existentes, conservando permisos de recurso. Probar bypass con X-Dev/Access/rol del cliente, acceso horizontal, docente no asignado, CSRF/origen y no-store; dev/fakes solo por modo explícito sin fallback.
- [x] 2.6 Integrar pantalla de acceso y gate React sin credenciales duraderas en almacenamiento web. Ejecutar E2E sintético nuevo: verificar correo → entrar → me → aplicación protegida → recargar → cerrar → denegar sesión anterior y URL privada directa. Cubrir estados de carga, error, teclado y expiración; no repetir el recorrido completo de persistencia aprobado.

## 3. Federación y vinculación en el mismo cambio

- [ ] 3.1 Implementar adaptador Google mediante biblioteca y proveedor fake para tests: firma/iss/aud/vigencia, state/nonce/PKCE, dominio verificado y callback exacto. Probar token ajeno/repetido, retorno abierto y correo/hd sin concesión docente.
- [ ] 3.2 Implementar mapeo issuer/subject a UUID y vinculación con sesión/reautenticación. Probar email coincidente sin unión, cambio de correo sin cambio de UUID, carrera entre dos UUID y rollback de vinculación fallida.
- [ ] 3.3 Solo con acceso autorizado, configurar cliente/callback y correo real con credenciales mínimas por entrada segura; verificar cuenta institucional real y ambas vías. Sin ello mantener pendiente aceptación institucional, sin bloquear pruebas sintéticas ni declarar éxito remoto.

### Desglose futuro de 3.1–3.3; ninguna subtarea implica autorización D

- [ ] 3.1.1 D01 y D02 alternativa A fueron aprobadas condicionalmente por el propietario; verificar almacenamiento efectivo de `auth-state:`, compatibilidad de unicidad específica o índice parcial, alcance de transacciones, correspondencia exacta validado/consumido y representación inequívoca provider/issuer/subject. Si alguna condición falla, detener y solicitar revisión humana; no adoptar B automáticamente.
- [ ] 3.1.2 Diseñar migración aditiva posterior a 0009, candidata 0010 previa comprobación, inventariar duplicados y fallar seguro sin fusiones; verificar integridad, privilegios mínimos, manifiesto y recuperación de fallos. Requiere D y autorización SQL/migración/destino y limpieza independientes.
- [ ] 3.1.3 Implementar y probar en PostgreSQL aislado con dos instancias y conexiones independientes: éxito de state válido una sola vez; a lo sumo un intercambio y sesión concurrentes; rechazo sin intercambio, sesión o vínculo ante duplicados incompatibles o discrepancia; correspondencia exacta validado/consumido, expiración, fallos, incertidumbre y permisos runtime. No reparar duplicados automáticamente ni inferir garantías distribuidas de memoria.
- [ ] 3.1.4 Integrar proveedor sintético y activación deshabilitada por defecto; probar configuración incompleta y firma, issuer, audiencia, vigencia, nonce, PKCE, correo verificado, dominio exacto y `hd` obligatorio, incluyendo negativos.
- [ ] 3.1.5 Integrar rutas y métodos explícitos con router real, contratos/puertos, callback exacto y retornos locales; probar límites, cookies, CSRF/origen, no-store, redirecciones abiertas, secretos y rutas nativas no autorizadas.
- [ ] 3.2.1 Verificar correspondencia inequívoca entre `providerId = google` e issuer autorizado, compatibilidad de Better Auth y unicidad candidata `(providerId, accountId)`; implementar resolución provider/issuer/subject a UUID solo si se cumplen las condiciones aprobadas. Probar cambio de correo, colisión sin unión automática y ausencia de concesión por claims; de lo contrario detener y pedir revisión humana.
- [ ] 3.2.1a Aplicar D07 antes de cualquier actualización OAuth: resolver una única identidad Google previamente vinculada y usuario interno existente; exigir correo interno previamente verificado y una concesión `auth_role_grants` válida, inequívoca y activa, obteniendo el rol solo del servidor. Denegar concesiones ausentes, inactivas, inválidas o ambiguas y probar ausencia de cambios, cuentas y sesiones indebidas; no aceptar actualizaciones automáticas como prueba de verificación previa.
- [ ] 3.2.1b Comprobar la concesión al crear y utilizar la sesión; probar revocación posterior, cambios o ambigüedad de concesión, preservación de contraseña y denegación de roles o preautorización derivados de claims. La evidencia sintética no demuestra garantías PostgreSQL integradas ni cierra D02.
- [ ] 3.2.2 Implementar vinculación explícita con sesión, reautenticación y prueba fresca; probar carrera hacia UUID diferentes, integridad y rollback SQL con conexiones independientes y usuario inactivo o sin rol.
- [ ] 3.2.2a Implementar D08 para la vía de contraseña usando Better Auth, sin crear ni extender sesiones; probar contraseña correcta e incorrecta, ausencia de reautenticación y regresión de login. Priorizar esta vía para la primera vinculación institucional.
- [ ] 3.2.2b Asociar la autorización de un solo uso a UUID, sesión y propósito; aplicar el reloj servidor y expirar exactamente a los 300 segundos. Probar vigencia, reutilización, concurrencia entre instancias independientes, asociación incorrecta, sesión revocada o expirada y resultado incierto; no renovar automáticamente ni inferir atomicidad distribuida de memoria.
- [ ] 3.2.2c Exigir intento OAuth posterior a reautenticación, con plazo máximo de 300 segundos sin exceder la autorización, y state, nonce, PKCE y política institucional; rechazar prueba anterior o expirada. Comprobar D07 y correo interno verificado antes del flujo y nuevamente en la frontera de persistencia; probar revocación concurrente, CSRF, límites y confidencialidad.
- [ ] 3.2.2d Mantener deshabilitada la reautenticación Google hasta demostrar frescura efectiva de la identidad ya vinculada al mismo UUID; probar que la sola emisión reciente de un ID token no satisface el requisito. No habilitar Google real por este cambio.
- [ ] 3.1.6 Integrar acceso y estados frontend en este worktree sin tocar UI/UX; probar preservación de contraseña, revocación, límite absoluto de ocho horas, cookies y ausencia de fallback dev o tokens de proveedor en frontend.
- [ ] 3.1.7 Ejecutar regresiones de seguridad y contratos, e incluir explícitamente suites OAuth en CI; verificar que realmente se ejecutan y no omiten casos. Requiere autorización para ejecutar pruebas y efectos asociados.
- [ ] 3.3.1 Con autorización específica de servicios, credenciales, costes y destino, aceptar Google institucional real y ambas vías; no presentar mocks como aceptación real.
- [ ] 3.3.2 Con autorizaciones específicas, validar por separado PostgreSQL remoto/Neon y Workers/Hyperdrive, consistencia tras escritura y operación final. No inferirlos de PostgreSQL local o Google real.

### Desglose futuro de D09 (primera activación institucional directa en QA); ninguna subtarea implica autorización D

- [x] 3.4.1 Con autorización D y de migración, crear `0013_google_activation_authorizations.sql`, actualizar `apps/api/migrations/manifest.json` y restringir `runtime-privileges.ts` (`SELECT, UPDATE` únicamente para runtime en `public.auth_activation_authorizations`). Verificar con pruebas de migración y privilegios mínimos.
- [x] 3.4.2 Implementar `activateInstitutionalGoogleIdentity` y su integración en `oauth-callback-composition.ts` conservando `accountLinking: { enabled: false }`, D01, D02, D06, D07 y D08. Cubrir escenarios G01–G12 con pruebas unitarias/integración sintéticas y en PostgreSQL aislado con conexiones concurrentes.
- [x] 3.4.3 Actualizar `session-worker.ts` y `better-auth.adapter.ts` para redirigir de forma segura ante rechazos del callback y cancelación Google (`/?auth_error=<codigo_cerrado>` con `institutional_access_denied`, `oauth_state_invalid`, `auth_unavailable`, `oauth_cancelled`), retirar `exposeInQaResponse` (`trace`/`correlationId`) de respuestas públicas y verificar G13 y G15 con tests HTTP de frontera.
- [x] 3.4.4 Actualizar `apps/web/src/components/SessionGate.tsx` y `SessionGate.test.tsx` para priorizar `Continuar con Google institucional`, conservar correo/contraseña y vinculación D08, evitar solicitar contraseña temporal y renderizar mensajes comprensibles sin enumeración ni JSON técnico (G14).
- [x] 3.4.5 Implementar herramienta CLI administrativa fuera del Worker para alta preautorizada sin contraseña, emisión y revocación de autorizaciones D09, con validación de dominio y ausencia de credenciales previas.
- [ ] 3.4.6 Con autorización SQL/QA y de despliegue QA, aplicar `0013` en Neon QA, redesplegar exclusivamente `is488-api-qa`, ejecutar validación real G01–G15 con cuentas de prueba y verificar CI verde en la rama. *(Pendiente: aceptación real G01/G02 con una segunda cuenta `@unsch.edu.pe` expresamente autorizada —solo existe 1 usuario en Neon QA— y CI tras push autorizado.)*

## 4. Verificación y salida

- [x] 4.1 Ejecutar solo controles y regresiones afectados: contratos, identidad/CSRF, nueva integración SQL, E2E de acceso, lint, tipos, formato y build; conservar los jobs CI aprobados. Ampliar regresión de persistencia únicamente si un cambio concreto la afecta.
- [x] 4.2 Validar este cambio y OpenSpec global, registrar evidencia por escenario y documentar configuración/operación segura. No marcar tareas de implementación sin salida real exitosa ni cerrar pendientes ajenos de EPIC-002.
- [ ] 4.3 Presentar resultado y riesgos para revisión humana. Git de escritura, PR, merge, despliegue y archivo/sincronización OpenSpec requieren autorizaciones propias; no están incluidos en esta propuesta.

## S. Spike local autorizado y verificado

- [x] S.1 Instalar Better Auth 1.7.14 y Kysely 0.29.7 exactos en este worktree; registrar 19 entradas nuevas y cero cambios de versión en paquetes existentes.
- [x] S.2 Preparar cluster exclusivo, roles separados y provisión sintética administrativa; aplicar el catálogo privado con el migrador existente, sin tocar bases preexistentes ni catálogo canónico. Conservar diagnóstico y resultados transaccionales separados.
- [x] S.3 Ejecutar 14 comprobaciones reales de HTTP, SQL y Chrome aislado: login, usuario UUID/rol, API de proyectos, recarga, logout, sesión revocada/expirada, cookies y rechazo de elevación de rol.
- [x] S.4 Verificar lint global, tipos del spike y builds locales de React/Worker; detener cluster y procesos del spike, manteniendo credenciales sintéticas únicamente en estado ignorado.

Resultado y alcance: [informe](../../../evidence/identity-access-spike/README.md). La autorización D y la evidencia de esta sección se limitan al spike. Las tareas 1.2–4.3 no se completan por esta demostración: el flujo definitivo, recuperación, fronteras de límites, vinculación, Google, correo real y Hyperdrive remoto conservan sus verificaciones pendientes. No hay archivo ni sincronización de specs canónicas.
