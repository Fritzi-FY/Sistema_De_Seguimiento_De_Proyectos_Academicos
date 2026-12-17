## Context

Base: `origin/main` actualizado a `f42dc0dd9dd9a2b3cb9189c8d4334c54937c6896`, rama `feature/identity-access`, worktree separado. Fuentes: [identity-access canónico](../../specs/identity-access/spec.md), [ADR-004](../../../ADR/ADR-004-authentication.md), [arquitectura](../../../docs/03-architecture.md), [seguridad](../../../docs/05-security-and-privacy.md), [modelo](../../../docs/04-data-model.md) y [estrategia de pruebas](../../../docs/06-test-strategy.md).

Hoy `AuthMiddleware` es inyectable, `dev-auth` acepta cabeceras solo en desarrollo/test y Access representa cinco actores sintéticos. El frontend dispone de `DEV_IDENTITIES`. Ninguno constituye sesión de usuario del producto. Los puertos de proyectos/Kanban y la fuente de asignación docente se reutilizan; autenticación no amplía permisos por proyecto.

## Goals / Non-Goals

Completar ingreso, usuario actual, continuidad y salida para ambas vías, separando identidad de autorización. El primer incremento demostrable será local y sintético; la aceptación federada y correo real necesitan sus propias pruebas.

Fuera de alcance: administración completa de usuarios/roles, autoasignación docente, matrícula institucional, importación de identidades históricas, MFA, múltiples organizaciones, “recordarme”, despliegue, archivo OpenSpec y repetición de suites de persistencia ya aprobadas. La recuperación de contraseña se mantiene en el diseño de la vía local, con el mecanismo de la biblioteca; no se ofrece un procedimiento manual inseguro.

## Decisions

### 1. Confirmado y provisional

Confirmado: dos vías según ADR-004 y Constitución; UUID público interno; roles y permisos comprobados en servidor; PostgreSQL con migrador versionado; sesiones sin estado autoritativo en memoria global; cookies `HttpOnly`, `Secure`, `SameSite`; ausencia de tokens duraderos en `localStorage`.

Aprobado por el usuario: cuentas sintéticas preautorizadas por herramienta local, solo correos provisionados, sin registro público; autoridad administrativa explícita del servidor para roles. Sesión máxima de 8 horas, revocable al cerrar, sin “recordarme” ni renovación del plazo absoluto. No se incorpora una política adicional de inactividad. El spike local demostró Better Auth 1.7.14 y Kysely 0.29.7 en workerd/PostgreSQL; la compatibilidad remota sigue pendiente. SPA/API del spike comparten origen HTTPS. No se confunde autenticación local con cabeceras dev.

### 2. Identidades y roles

Modelo lógico, cuyo DDL depende del spike:

| Registro              | Invariante                                                                                                                                                |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Usuario de aplicación | UUID generado por servidor, correo normalizado único y verificado, estado controlado por servidor.                                                        |
| Identidad externa     | Clave única `(provider, issuer, subject)` ligada a un UUID interno; `subject` no se transforma ni se sustituye por email.                                 |
| Credencial local      | Gestionada por la biblioteca madura y ligada al mismo usuario; sin contraseñas en claro ni hashing casero.                                                |
| Concesión de rol      | Registro separado del perfil editable, con actor y evidencia de concesión; runtime ordinario sin permiso de elevar roles.                                 |
| Sesión/verificación   | Modelo revisado de la biblioteca, expiración y revocación autoritativas en servidor; tokens y credenciales nunca aparecen en respuestas de perfil o logs. |

Google se valida en backend: firma, emisor permitido, audiencia, vigencia, nonce/state y PKCE mediante biblioteca, correo verificado y política institucional. `hd` no concede roles ni sustituye la autorización; si se exige pertenencia a Workspace, se valida ese claim y no solo el sufijo del email. Referencia primaria: [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect). Google distingue `sub` estable de un correo que puede cambiar; el adaptador normaliza únicamente los emisores Google expresamente permitidos.

El correo es contacto/elegibilidad, no clave de unión de proveedores. Un cambio de correo del proveedor no cambia el UUID ni reasigna recursos; la actualización del contacto principal requiere verificación y unicidad. No se aplican equivalencias de puntos o alias de Gmail para fusionar usuarios.

Un login externo ya vinculado recupera su UUID y rol autorizado. Una identidad desconocida no obtiene sesión de producto hasta completar la política de alta aprobada; en el primer incremento se exige la provisión controlada aprobada. Dominio, `hd`, nombre, rol de un token externo, cabeceras y cuerpo de request jamás conceden `teacher`/`admin`. Ser propietario de proyecto tampoco concede un rol global. La asignación docente por proyecto sigue siendo otra relación.

La vinculación requiere sesión vigente del usuario destino, reautenticación de la vía actual y prueba fresca de la nueva identidad. Transacción y unicidad impiden vincular la misma identidad a dos UUID. Igual email sin esa prueba no fusiona cuentas; se da una respuesta controlada sin revelar otra cuenta. El desvinculado y cambio de correo no se añaden a la primera vertical.

### 3. Flujo y contratos propuestos

| Entrada                                                              | Resultado                                                                                                                                                              |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/auth/sign-in/email`                                       | Verifica credencial, elegibilidad, estado y correo; rota sesión antes de emitir cookie. Error genérico para credencial/cuenta no válida.                               |
| `POST /api/auth/verification/request` y confirmación de verificación | Camino controlado de verificación para cuentas habilitadas; token acotado y de un uso. El GET de un enlace solo presenta confirmación, sin consumirlo por un prefetch. |
| Inicio/callback Google bajo `/api/auth/`                             | Redirección y callback validados; URI exacta y destino de retorno local permitido; nunca aceptar redirección arbitraria.                                               |
| `GET /api/auth/me`                                                   | UUID, perfil mínimo y rol autorizado; `401` sin sesión; sin secretos y `Cache-Control: private, no-store`.                                                             |
| `POST /api/auth/sign-out`                                            | Revoca sesión y expira cookie; idempotente. Solo anuncia cierre confirmado tras respuesta válida.                                                                      |
| Vinculación bajo `/api/auth/identities/`                             | Sesión y reautenticación obligatorias; nunca aceptar un UUID destino elegido por cliente.                                                                              |

Son contratos de aplicación a formalizar con Zod/OpenAPI, no promesas sobre rutas nativas de una biblioteca aún no elegida. La recuperación usa tokens de un uso y vencimiento; al confirmar un cambio de contraseña revoca las sesiones previas. El correo fake existe solo en test/desarrollo explícitos y nunca sirve como aceptación de entrega real.

### 4. Sesión y protección

Cookie con alcance mínimo, sin dominio amplio, `HttpOnly`, `Secure`, `SameSite=Lax` como propuesta para retorno OAuth y prefijo `__Host-` donde corresponda. El desarrollo usará HTTPS local para verificar flags reales; no se relajan flags productivos ni se instala un certificado en esta fase.

Servidor comprueba sesión, estado y rol vigente en cada operación protegida; lectura consistente tras revocación, sin caché compartida o cookie de roles autoritativa. El primer incremento no renueva automáticamente la sesión ni extiende su vencimiento absoluto de 8 horas. Deshabilitar usuario o cambiar rol invalida privilegios en nuevas solicitudes sin conservar roles obsoletos. No se promete cancelar retroactivamente una escritura ya autorizada en vuelo.

Origin/CSRF de la biblioteca en mutaciones, incluyendo login/logout/vinculación; `SameSite` solo no basta. Callback usa state/nonce de un uso y expiración. CORS, si llega a necesitarse, usa orígenes exactos con credenciales, nunca `*`. Errores no enumeran cuentas; intentos y verificación tienen límites por cuenta/origen, plazos y pruebas de frontera según configuración revisada. No se reintentan automáticamente mutaciones por un `401` o un fallo de transporte.

En modo sesión, rechazar cabeceras `X-Dev-*` como autoridad y no aceptar service tokens Access como usuarios. Mantener adaptadores fake/dev como elección explícita de test/desarrollo, incompatibles con la composición productiva de sesión. Una configuración incompleta falla cerrada. Salud técnica mínima y rutas de acceso expresamente permitidas no exponen datos de usuario; el resto de la API requiere sesión y permisos de recurso.

Frontend inicia en estado de comprobación de sesión, sin pintar datos privados antes de `me`. Sin sesión muestra acceso; ante `401` elimina datos privados en memoria y vuelve a acceso, sin convertir errores de transporte en “sesión válida” ni enviar cabeceras dev. Recarga consulta `me`; logout confirmado vacía cachés de usuario. Un fallo de logout muestra estado no confirmado y no afirma revocación. No persiste tokens en almacenamiento web.

### 5. Puertos y archivos previstos

- Dominio/aplicación: usuario/identidad/rol/sesión y casos de uso de entrar, verificar, recuperar, obtener usuario, vincular y cerrar. Dependencia solo de puertos de identidad, sesión, repositorio, correo, reloj y auditoría.
- `packages/shared/src/contracts/identity-access.contract.ts` y puertos de identidad/sesión: DTO mínimos, UUID y roles enumerados; adaptador al `AuthUserContext` existente.
- `apps/api/src/application/use-cases/` y `apps/api/src/infrastructure/auth/`: biblioteca encapsulada, Google y correo, fakes identificados.
- `apps/api/src/infrastructure/http/`: router de acceso, middleware de sesión, composición y contrato OpenAPI. Se reutilizan los casos de uso de producto sin mover sus reglas al frontend.
- `apps/api/migrations/sql/0005_identity_access.sql`, manifiesto y ACL versionadas: nombres físicos por revisar con el spike; migración manual/aditiva y privilegios mínimos. No SQL de arranque ni modificación de 0001–0004.
- `apps/web/src/`: acceso, comprobación/estado de sesión y cliente API común; sustitución del selector dev solo en modo autenticado.
- Pruebas de identidad/cookies/CSRF, SQL del nuevo esquema y un E2E de acceso. La infraestructura CI SQL existente se reutiliza si cubre el nuevo objetivo; no se reproduce el recorrido de persistencia aprobado sin un cambio que lo afecte.

Los UUID de actores históricos de proyectos/tareas no se reescriben ni se unen por correo. No se imponen FKs nuevas a datos históricos sin inventario y autorización. Para fixtures sintéticos se vinculan explícitamente los UUID de prueba; adoptar cuentas o datos reales requiere un paso separado aprobado.

### 6. Spike y orden de entrega

1. Verificar biblioteca/versiones sin promoción anticipada: compilación Workers, API de cookies y rutas, hashes y verificación/recuperación, UUID/adaptación del esquema, roles separados, PostgreSQL/Hyperdrive, sesiones y CSRF. Ensayo local sintético primero; cualquier instalación o validación remota necesita su autorización propia.
2. Vertical local preautorizada: verificación, credencial, sesión/me/logout y protección integral API/frontend; integración SQL y navegador con proveedor fake de correo explícito.
3. Google y vinculación: tests con proveedor fake; aceptación institucional real solo con cliente/callback y cuenta real autorizados. La contingencia local sigue disponible con correo configurado.

Si el spike falla, detenerse y comunicar la incompatibilidad; no escribir un sistema casero ni sustituir silenciosamente proveedores. Ausencia de proveedor de correo real no habilita cuentas sin verificar. Los demás pendientes del PR #5 (E2E general, recuperación operativa y aceptación remota) no se cierran por este cambio.

## Risks / Trade-offs

La provisión controlada aprobada reduce el alcance inicial: únicamente el operador administrativo concede altas y roles a los correos provisionados. La vinculación explícita añade un paso y evita tomar cuentas por compartir correo. Consultar estado/roles en servidor evita privilegios obsoletos y debe medirse antes de introducir caché. Un fake valida contratos, no entrega de correo ni política institucional de Google.

## Decisiones y credenciales indispensables

Las decisiones aprobadas y las credenciales por etapa están enumeradas en [proposal.md](proposal.md). El spike utilizó un cluster exclusivo nuevo en 127.0.0.1:55510, base is488_auth_spike, con roles sintéticos separados. No utilizó is488_dev ni bases preexistentes. No necesita credenciales Google/correo real. No se recopilan contraseñas institucionales. No se añaden decisiones sobre hosting, IA, Kanban o planes comerciales.

## Resultado técnico local

Evidencia: [informe](../../../evidence/identity-access-spike/README.md), [14 escenarios](../../../evidence/identity-access-spike/results.json), [versiones](../../../evidence/identity-access-spike/dependencies.json) y [transacciones](../../../evidence/identity-access-spike/migrations.json).

Se generó DDL fuera del Worker y se aplicó mediante el migrador existente en un catálogo privado del spike: 0001–0004 intactas y 0005 exclusiva de prueba. El catálogo canónico no cambió. El DDL usa public explícito y omite únicamente el CREATE SCHEMA redundante no admitido por el migrador. La concesión de roles es una tabla separada, de solo lectura para runtime.

Better Auth 1.7.14 asigna 24 horas por defecto cuando rememberMe=false; el adaptador fija esa opción y limita expiresAt en el hook del servidor a createdAt + 8 horas. Cookie sin MaxAge, renovación y cookieCache deshabilitados. Se espera la validación de esquema y la respuesta HTTP antes de cerrar el pool por request. El DTO de aplicación no expone el token devuelto por la ruta nativa de login.

La pantalla React aislada probó la API real de proyectos con el middleware inyectado. El frontend de producto conserva DEV_IDENTITIES; todavía requiere integración definitiva, contratos Zod/OpenAPI, CSRF integral de mutaciones y las pruebas pendientes de la sección 2. Google y la vinculación no se implementaron. No se construyó autenticación propia ni se promovió Better Auth a decisión definitiva para producción.

## Plan de federación institucional para revisión C

### Política confirmada y fronteras

El propietario confirmó como requisitos simultáneos `email_verified === true`, dominio exacto de correo `unsch.edu.pe` y `hd` obligatorio igual al mismo dominio tras normalización de dominio. La biblioteca verifica criptográficamente firma, emisor, audiencia y vigencia; el backend exige además state, nonce y PKCE. No hay alta pública, unión por correo ni roles derivados de claims. Usuario preautorizado, estado activo y rol proceden del servidor; el UUID interno permanece estable. Se conserva contraseña y el máximo absoluto de ocho horas, revocación, cookies, CSRF, origen y ausencia de fallback dev. Tokens y secretos no se entregan al frontend ni a logs.

Flujo previsto: navegador → inicio permitido con destino local → proveedor → callback exacto → validación criptográfica y consumo de state → identidad `(provider, issuer, subject)` vinculada → consulta consistente de usuario/rol → sesión/cookie. Vinculación es un flujo separado con sesión vigente, reautenticación y prueba fresca de la identidad externa; nunca se selecciona UUID por el cliente. La frontera del proveedor no concede autorización de aplicación.

### D01. State y transacciones: estrategia aprobada condicionalmente

Decisión humana: se aprueba la estrategia de unicidad específica para estados OAuth, consumo atómico y correspondencia exacta, sujeta a verificación técnica. Se preserva el comportamiento de los demás mecanismos de verificación. Se aprovechará el consumo nativo de Kysely mediante PostgreSQL solo si demuestra las garantías exigidas entre instancias y conexiones independientes; no se fija SQL definitivo. La implementación y la evidencia PostgreSQL permanecen pendientes.

Better Auth 1.7.14 genera el identificador `auth-state:` antes de su procesamiento; comprobar con la configuración real de `verification.storeIdentifier` y los datos efectivos si ese prefijo permanece almacenable y si una restricción específica o índice parcial es compatible. Determinar el alcance efectivo de las transacciones y demostrar la correspondencia exacta entre el registro validado y el consumido. Ante duplicados incompatibles o discrepancias, ningún flujo afectado podrá intercambiar código, crear sesión ni vincular identidad; no se reparará mediante eliminación o fusión automática. Expiración, reutilización y error de almacenamiento o resultado incierto fallan de forma segura.

El adaptador Kysely observado ofrece `consumeOne` nativo como `DELETE … RETURNING` para PostgreSQL; la configuración actual no engloba búsqueda, consumo y limpieza en una transacción real. Una fila consumida atómicamente y un bloqueo JavaScript local no acreditan consumo único lógico entre Workers. Evaluar alcance y habilitación real de transacciones junto con unicidad, aislamiento, expiración y fallo de almacenamiento; activar transacciones por sí solo no demuestra la propiedad. Criterio: a lo sumo un flujo exitoso, intercambio y sesión por state válido incluso con conexiones e instancias independientes. Ante resultado incierto no reintentar automáticamente ni declarar rollback o éxito sin confirmación; detener efectos y preservar evidencia saneada autorizada.

### D02–D03. Identidad y migración: alternativa A aprobada condicionalmente

Decisión humana: se aprueba condicionalmente la alternativa A, sujeta a demostrar que satisface inequívocamente la terna normativa `(provider, issuer, subject)`. `providerId` identifica el proveedor, `accountId` representa el subject estable sin transformación, el issuer autorizado se asocia inequívocamente al proveedor y `userId` referencia el UUID interno; la unicidad candidata es `(providerId, accountId)`. Para Google debe verificarse que `providerId = google` corresponde inequívocamente al issuer autorizado por la configuración OIDC y que las búsquedas de Better Auth preservan esa invariante. Evaluar colisiones, datos existentes y nuevos emisores. La alternativa B, issuer explícito, permanece como contingencia y no se adopta automáticamente.

La identidad conserva el UUID ante cambios de correo, sin fusiones automáticas por correo. La vinculación exige sesión, reautenticación, prueba fresca y usuario preautorizado; los roles proceden exclusivamente del servidor. Demostrar unicidad bajo vínculos concurrentes, integridad referencial y rollback. Si fallan las condiciones técnicas de D01 o D02, detener la implementación futura y solicitar revisión humana antes de elegir otra estrategia.

Verificar datos existentes y duplicados antes de imponer unicidad; fallar cerrado ante incompatibilidad, sin eliminar ni fusionar cuentas. Probar identidades competidoras hacia UUID diferentes, cambios de correo, integridad referencial y rollback. Una migración posterior a 0009, candidata 0010, requiere verificar numeración y manifiesto al implementar; no modificar migraciones históricas. Definir auditoría, validación de esquema, permisos mínimos —en particular roles de aplicación de solo lectura para runtime— y recuperación ante resultado incierto; no inferir que una falla de cierre revierta un commit confirmado.

### D04. Activación y exposición controladas

Propuesta para revisión: Google deshabilitado por defecto y habilitación explícita. Nombres candidatos, no definitivos: `AUTH_GOOGLE_ENABLED`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_INSTITUTIONAL_DOMAIN`. La configuración no puede ampliar el dominio autorizado y, si se habilita incompleta, falla cerrada. Better Auth instalado usa `POST /api/auth/sign-in/social` y `GET /api/auth/callback/google`; acordar lista estricta de rutas y métodos sin publicar el handler completo. Validar callback exacto y retornos locales, rechazar redirecciones abiertas, limitar entrada y frecuencia, conservar `Set-Cookie`, `private, no-store`, origen y CSRF. Errores no enumeran usuarios ni muestran secretos; minimizar tokens Google persistidos y verificar el comportamiento real de la biblioteca. Contratos Zod/OpenAPI, puertos y composición deben reflejar solo los flujos autorizados.

### D07. Autoridad de acceso y verificación interna previa

Decisión humana aprobada: `auth_role_grants.active` representa el estado activo y la preautorización administrativa del usuario cuando existe una única concesión válida y activa. La ausencia de concesión, una concesión inactiva o inválida, o un resultado ambiguo deniega el acceso. El rol se obtiene exclusivamente de esa autoridad del servidor; los claims externos no conceden roles ni preautorización.

La identidad interna y el vínculo Google al UUID deben existir previamente. Tras validar provider, issuer y subject, y antes de cualquier actualización de usuario, cuenta o atributo de verificación derivada del callback OAuth, se debe resolver una única identidad vinculada y comprobar que su usuario existe, que su correo interno ya está verificado y que tiene la concesión exigida. La actualización automática de `emailVerified` por la biblioteca no demuestra verificación interna previa. No se crean ni vinculan identidades implícitamente.

La autorización se comprueba al crear la sesión y de nuevo durante su utilización, con las garantías existentes de lectura y revocación. La retirada o invalidación de la concesión deniega solicitudes protegidas posteriores, sin afirmar cancelación retroactiva de operaciones ya autorizadas. D07 no acredita D02 ni la integración PostgreSQL, que siguen pendientes; Google real permanece bloqueado mientras falten esas garantías.

### D08. Reautenticación reciente para vinculación

Decisión humana aprobada: la sesión vigente no sustituye la reautenticación de la vía actual. Para sesiones iniciadas con contraseña, se exige nuevamente la contraseña actual mediante la verificación de credenciales existente de Better Auth, sin crear otra sesión ni extender el vencimiento absoluto de ocho horas. Esta vía se prioriza para la primera vinculación institucional. Cookies, tokens anteriores, códigos por correo e identidades de desarrollo no sustituyen esa comprobación.

La reautenticación exitosa habilita una autorización ligada al UUID interno, a la sesión vigente y al propósito explícito de vinculación. El servidor mide su vigencia desde el éxito: al alcanzar 300 segundos expira. La autorización es de un solo uso incluso entre instancias independientes, no renovable automáticamente ni transferible entre solicitudes, usuarios, sesiones o propósitos. El intento OAuth se inicia después de reautenticar y dura como máximo 300 segundos, sin superar el vencimiento de la autorización. La prueba externa debe ser nueva y conservar state, nonce, PKCE y la política institucional estricta.

Una sesión iniciada mediante Google solo puede reautenticarse con la identidad Google previamente vinculada al mismo UUID y con evidencia confiable de frescura efectiva del proveedor. La mera emisión reciente de un ID token no demuestra esa frescura. Esta modalidad permanece deshabilitada mientras no se demuestre; Google real sigue deshabilitado. Se aplican D07 y el correo interno previamente verificado antes de autorizar la vinculación y se comprueban nuevamente dentro de la frontera de persistencia. Expiración, revocación, discrepancia o resultado incierto impiden vincular. Se conservan límites de intentos, CSRF, confidencialidad y revocación; no se infiere atomicidad distribuida de memoria local.

### Evidencia, pruebas y secuencia futura

El usuario aportó resultados sintéticos: state 2/2, OIDC 1/1 y HTTP 1/1; no se ejecutan en C ni acreditan PostgreSQL distribuido, Worker integrado o proveedores reales. Quedan diferidas la prueba de proveedor con posible JWKS externo y la prueba diagnóstica de replay. La aserción HTTP actual compara con `origin` sin barra final; el informe anterior que citó una barra no describe el archivo actual.

Incrementos sujetos a autorizaciones independientes: 0 planificación; 1 persistencia, unicidad y atomicidad con pruebas SQL aisladas; 2 proveedor sintético; 3 vinculación; 4 frontend en este worktree, sin intervenir UI/UX; 5 regresiones e inclusión explícita CI; 6 aceptación Google con cuenta y cliente autorizados; 7 validación separada de PostgreSQL remoto/Neon, Workers e Hyperdrive e integración final. Cada incremento requiere cerrar dependencias y revisar evidencia del anterior; un fallo crítico, duplicados incompatibles o resultado incierto detiene efectos posteriores. PostgreSQL local real, Google institucional, Neon y Workers/Hyperdrive son evidencias diferentes. No se asume costo cero para servicios o cuotas aún no evaluados.

### Matriz de trazabilidad para revisión

La evidencia existente de esta matriz es la comunicada por el usuario y es exclusivamente sintética; no reemplaza pruebas pendientes ni autoriza ejecutarlas. D significa autorización de implementación independiente; SQL requiere además destino, migración, escrituras y limpieza explícitos. Real requiere servicio, credenciales, costes y alcance específicos.

| Requisito / escenario | Componente y tipo | Evidencia existente | Evidencia y aceptación pendientes | Autorización |
| --- | --- | --- | --- | --- |
| Institutional identity: firma, issuer, audiencia, vigencia, nonce, PKCE, correo y `hd` | Proveedor y callback; sintética negativa e integrada | OIDC 1/1 sintética aportada | Rechazos exhaustivos, intercambio PKCE incorrecto y router real; ningún acceso indebido | D y ejecución de pruebas |
| Single-use OAuth state: éxito, repetición, duplicados, expiración y almacenamiento fallido | Adaptador/state; SQL con instancias y conexiones independientes | State 2/2 y HTTP 1/1 sintéticas aportadas | State válido completo tiene éxito una vez; a lo sumo un intercambio y sesión bajo concurrencia; ningún intercambio, sesión o vínculo ante duplicados incompatibles, discrepancia o incertidumbre; correspondencia exacta con SQL real aislado | D, SQL y ejecución de pruebas |
| Stable internal identity: vinculación y UUID | Puerto, adaptador y migración; SQL concurrente y negativa | Ninguna acreditada | Demostrar correspondencia inequívoca de issuer para A; carrera entre UUID, rollback, correo cambiado o coincidente sin unión, integridad y ACL; parar si no se demuestra | D, SQL y ejecución de pruebas |
| Controlled Google entry: callback, retorno, CSRF, cookies y secretos | Router/Worker y contratos; HTTP integrada | HTTP 1/1 aislada aportada | Deshabilitado, config incompleta, rutas permitidas, origen, no-store, errores y redirecciones; sin secretos expuestos | D y ejecución de pruebas |
| Privilege assignment y session lifecycle | Autorización, sesión y frontend; regresión y E2E sintética | Spike histórico separado, sin aceptación Google | Rol solo servidor, usuario inactivo, logout/revocación, contraseña y ocho horas absolutas | D y ejecución de pruebas |
| Ejecución y aceptación de infraestructura | CI, PostgreSQL local, Google real, Neon, Workers/Hyperdrive | Ninguna aceptación federada o remota acreditada | Suites ejecutadas sin omisiones y resultados independientes por entorno; sin extrapolar mocks | D/CI; SQL o Real según destino |

## Plan de primera activación institucional directa (D09) para revisión C

### 1. Decisión aprobada conceptualmente y relación con D01–D08

El propietario confirmó que la vinculación D08 con contraseña y Google real funciona en QA y aprobó conceptualmente **D09**: permitir acceso directo con Google institucional para usuarios expresamente preautorizados con activación pendiente, sin contraseña inicial obligatoria ni registro público, manteniendo **D08** para cuentas que ya poseen credenciales locales establecidas y conservando UUID, roles, permisos e historial. El alcance de este diseño es exclusivamente **QA** (`is488-api-qa` / Neon QA).

Relación invariante con decisiones previas:

- **D01 (state de un uso y consumo exacto):** todo callback D09 reutiliza `wrapOAuthStateAdapter`, `createOAuthExchangeBarrier` y `consumeExactOAuthState` sobre `auth_verification`; ningún rechazo o fallo de almacenamiento intercambia código ni activa cuentas.
- **D02–D03 (unicidad federada y UUID estable):** se preserva el índice parcial único `(providerId, accountId)` (`0011`) y la vinculación al UUID interno preexistente sin fusiones por correo.
- **D04 (entrada controlada):** las rutas permitidas siguen siendo `POST /api/auth/sign-in/social` y `GET /api/auth/callback/google` (más rutas D08 existentes), con validación estricta de origen, `no-store` y cookies seguras.
- **D06 (doble barrera y privilegios mínimos):** la barrera de intercambio y el mínimo privilegio del rol SQL de runtime permanecen intactos.
- **D07 (autoridad de acceso y concesión de rol):** ningún claim externo ni `hd` concede rol ni preautorización; toda activación y posterior sesión exige una fila única y activa en `public.auth_role_grants`.
- **D08 (vinculación con reautenticación):** las cuentas que ya tienen credencial local (`providerId = 'credential'` en `public.auth_account`) quedan **excluidas de D09** y continúan obligadas a iniciar sesión con contraseña y reautenticarse dentro de 300 s mediante `auth_link_intents` (`0012`).

### 2. Comportamiento funcional A / B / C en `Continuar con Google institucional`

Tras validar state/PKCE/nonce (D01/D06), intercambiar el código y validar criptográficamente el ID token Google (`iss = https://accounts.google.com`, firma JWKS, `aud`, vigencia, `nonce`, `email_verified === true`, dominio exacto `unsch.edu.pe` y `hd === 'unsch.edu.pe'`):

- **Ruta A — Identidad Google previamente vinculada:** existe exactamente una fila `public.auth_account("providerId" = 'google', "accountId" = sub)`. Se comprueba D07 (`auth_user."emailVerified" = true`, `auth_role_grants.active = true` y rol permitido) y se crea la sesión respetando UUID, rol y límite absoluto de 8 horas (`MAX_SESSION_SECONDS = 28800`, `auth_method = 'google'`).
- **Ruta B — Usuario pendiente de primera activación (D09):** no existe `auth_account` para `('google', sub)`. En una transacción PostgreSQL única (`BEGIN ... COMMIT`), el backend resuelve una autorización administrativa vigente en `public.auth_activation_authorizations` cuyo `expected_email` coincida con el correo verificado por Google, verifica `auth_role_grants` activa (D07) y verifica ausencia total de `auth_account` previos para ese `user_id` (sin `credential` ni otro `google`), inserta `auth_account('google', sub, user_id)`, consume atómicamente la autorización (`consumed_at = clock_timestamp()`, `consumed_account_id`) y habilita la creación de sesión autorizada para ese mismo UUID.
- **Ruta C — Usuario no autorizado o condición incumplida:** si falta autorización D09 vigente, está expirada o revocada, el correo no coincide, el usuario ya tiene credencial `credential` (debe usar D08), el `sub` pertenece a otro UUID, falta concesión D07 activa o falla la transacción, se hace `ROLLBACK`, no se crean usuarios, cuentas ni roles y se deniega el acceso con redirección segura sin enumerar cuentas.

### 3. Evaluación de migración aditiva candidata `0013` (descrita, NO creada)

**Conclusión de evaluación:** Sí se requiere una migración aditiva **`0013_google_activation_authorizations.sql`**.

- **Por qué no basta el esquema actual (`0005`–`0012`):**
  - `public.auth_role_grants` (`0005`) modela concesión continua de rol sin expiración, revocación de primera activación ni consumo único.
  - `public.auth_link_intents` (`0012`) exige `FOREIGN KEY (session_id, user_id) REFERENCES public.auth_session(id, "userId")`, `auth_method = 'password'` y vencimiento de 300 s tras reautenticación D08; no puede reutilizarse para usuarios sin sesión previa ni contraseña.
  - `public.auth_user` no distingue una activación administrativa acotada, revocable y de un solo uso sin mezclar responsabilidad de identidad con autorización administrativa.

**DDL candidato propuesto para `0013_google_activation_authorizations.sql` (pendiente de autorización SQL/D):**

```sql
CREATE TABLE public.auth_activation_authorizations (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.auth_user(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose = 'google-first-activation'),
  expected_email text NOT NULL CHECK (
    expected_email = lower(expected_email)
    AND expected_email ~ '^[^@\s]+@unsch\.edu\.pe$'
  ),
  issued_by text NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revoked_by text,
  consumed_at timestamptz,
  consumed_account_id uuid REFERENCES public.auth_account(id) ON DELETE RESTRICT,
  CHECK (expires_at > issued_at),
  CHECK (expires_at <= issued_at + interval '30 days'),
  CHECK ((revoked_at IS NULL) = (revoked_by IS NULL)),
  CHECK (revoked_at IS NULL OR revoked_at >= issued_at),
  CHECK (consumed_at IS NULL OR (revoked_at IS NULL AND consumed_at >= issued_at AND consumed_at < expires_at)),
  CHECK ((consumed_at IS NULL) = (consumed_account_id IS NULL))
);

CREATE UNIQUE INDEX auth_activation_authorizations_pending_user_unique
  ON public.auth_activation_authorizations (user_id)
  WHERE consumed_at IS NULL AND revoked_at IS NULL;

CREATE UNIQUE INDEX auth_activation_authorizations_pending_email_unique
  ON public.auth_activation_authorizations (lower(expected_email))
  WHERE consumed_at IS NULL AND revoked_at IS NULL;
```

- **Privilegios mínimos propuestos en `runtime-privileges.ts`:**
  - `public.auth_activation_authorizations`: otorgar al rol de runtime exclusivamente `SELECT, UPDATE` (`since: 13`), **sin `INSERT` ni `DELETE`**. Así el Worker nunca puede auto-emitir ni borrar autorizaciones administrativas; únicamente las consulta y consume atómicamente (`consumed_at`, `consumed_account_id`) durante la activación.
  - Bajo **DN-01 (Opción A aprobada)**, los usuarios provisionados exclusivamente para primera activación Google inician con `auth_user."emailVerified" = false`; `auth_user` ya posee `UPDATE` para el runtime (`0005`), pero la activación D09 solo actualizará `"emailVerified" = true` dentro de la misma transacción verificada, después de validar criptográficamente la identidad institucional y bloquear `FOR UPDATE` la autorización D09 vigente. En los demás flujos (D07 y D08), `emailVerified = true` previo sigue siendo requisito estricto.
- **Procedimiento de recuperación compatible con la migración aditiva `0013`:**
  - `0013_google_activation_authorizations.sql` es estrictamente aditiva: no modifica `0001–0012` ni altera columnas/datos existentes de `auth_user`, `auth_account`, `auth_session` o `auth_role_grants`.
  - Si es necesario revertir el despliegue D09, basta redesplegar la versión previa del Worker (que ignora la nueva tabla) o revocar masivamente las autorizaciones pendientes mediante la CLI administrativa (`UPDATE revoked_at = clock_timestamp(), revoked_by = ... WHERE consumed_at IS NULL AND revoked_at IS NULL`), manteniendo intactos D07, D08, contraseña y proyectos sin `DROP` destructivo.

### 4. Diseño técnico en arquitectura hexagonal y Better Auth

1. **Preservación estricta de `accountLinking: { enabled: false }`:**
   - Better Auth mantiene `accountLinking: { enabled: false }` en `authOptions` y `oauthCallbackOptions` para impedir toda unión automática por correo dentro de la biblioteca.
   - En `oauthCallbackOptions.getUserInfo(tokens)`:
     1. Se valida la identidad OIDC mediante `provider.getUserInfo(tokens)` (`google-oidc.ts`).
     2. Si `input.linkIdentity` está presente (flujo D08), se ejecuta `commitGoogleLinkIdentity`.
     3. En flujo de entrada directa (`/api/auth/sign-in/social` → `callback`), primero se ejecuta `authorizeIdentity(profile.sub)` (Ruta A).
     4. Solo si `authorizeIdentity(profile.sub)` devuelve `null` y existe `input.activateIdentity` (Ruta B / D09), se ejecuta `activateInstitutionalGoogleIdentity(pool, { subject: profile.sub, email: profile.email })`.
     5. Si `activateInstitutionalGoogleIdentity` retorna `{ status: 'activated', userId }`, la fila `auth_account('google', sub)` ya quedó confirmada mediante `COMMIT` antes de retornar `profile` a Better Auth; por tanto `handleOAuthUserInfo` encuentra `accountOwner.kind === 'owned'` (nunca `emailMatch`), aplica `databaseHooks.session.create.before` (que revalida D07 y fija `expiresAt <= createdAt + 28800s` y `authMethod = 'google'`), y emite la cookie segura sin activar `accountLinking`.
     6. Si retorna `'rejected'`, `getUserInfo` devuelve `null`, `authorized` permanece `undefined` y no se crea sesión.
2. **Transacción PostgreSQL `activateInstitutionalGoogleIdentity`:**
   - `BEGIN` → consulta de bloqueo `SELECT ... FROM public.auth_activation_authorizations a JOIN public.auth_user u ... JOIN public.auth_role_grants g ... WHERE a.purpose = 'google-first-activation' AND lower(a.expected_email) = lower($email) AND lower(u.email) = lower($email) AND a.revoked_at IS NULL AND a.consumed_at IS NULL AND a.expires_at > t.instant AND g.active = true AND g.role IN ('student', 'teacher', 'admin') FOR UPDATE OF a, u`.
   - Bloqueo y verificación de ausencia de cuentas previas para ese `user_id` (`SELECT id, "providerId" FROM public.auth_account WHERE "userId" = $userId FOR UPDATE`) → si `rows.length > 0` (por ejemplo, ya existe `credential` o ya tiene `google`), `ROLLBACK` y rechazo (`G10`).
   - Verificación de ausencia de vínculo `('google', sub)` en cualquier UUID (`SELECT id FROM public.auth_account WHERE "providerId" = 'google' AND "accountId" = $subject FOR UPDATE`) → si `rows.length > 0`, `ROLLBACK` y rechazo (`G09`).
   - `INSERT INTO public.auth_account ... RETURNING id` → `UPDATE public.auth_activation_authorizations SET consumed_at = clock_timestamp(), consumed_account_id = $accountId WHERE id = $authId AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at > clock_timestamp() RETURNING id` → `UPDATE public.auth_user SET "emailVerified" = true WHERE id = $userId` (DN-01 Opción A) → `COMMIT`.
   - **Fallo posterior en creación de sesión:** como la activación D09 confirma el vínculo en PostgreSQL antes de que `BetterAuth` emita la sesión, si la creación de sesión falla después del `COMMIT` (por ejemplo por error transitorio), un nuevo intento de login con Google resolverá la Ruta A (identidad ya vinculada bajo D07) sin repetir la activación consumida.
   - Ante error SQL (`23505`, `23503`, `23514`) o cualquier excepción previa al `COMMIT`, `ROLLBACK` seguro sin efectos parciales (`G08`, `G12`).
   - No se mantienen transacciones abiertas durante comunicaciones externas: la descarga JWKS y el intercambio de código con Google ocurren antes de abrir la transacción PostgreSQL D09.

### 5. Estrategia de aprovisionamiento administrativo

- **Principio:** Ningún endpoint público o de runtime emite usuarios, roles ni autorizaciones D09. Todo aprovisionamiento y revocación se ejecuta desde herramienta administrativa CLI fuera del Worker (ampliando el patrón de `apps/api/scripts/` usando credenciales administrativas/migrador contra el destino explícito).
- **Operaciones administrativas soportadas:**
  1. **Alta de usuario pendiente de activación D09 (estudiante/docente sin contraseña):** en transacción única crea `auth_user` (UUID generado por servidor), `auth_role_grants` (`active = true`, `granted_by`) y `auth_activation_authorizations` (`purpose = 'google-first-activation'`, `expected_email`, `issued_by`, `expires_at`).
  2. **Emisión de autorización D09 para usuario existente elegible:** verifica que el `user_id` exista, tenga `auth_role_grants` activa y no posea filas en `auth_account` (`credential` ni `google`).
  3. **Revocación administrativa:** marca `revoked_at = clock_timestamp()` y `revoked_by` sobre autorizaciones pendientes no consumidas (`G07`).
- **Convivencia con D08:** Los usuarios que ya tienen contraseña establecida (`providerId = 'credential'`) no reciben autorización D09 y continúan usando su contraseña y vinculación explícita D08.

### 6. Experiencia de usuario y saneamiento de respuestas públicas

- **`SessionGate.tsx`:**
  - Presenta **Continuar con Google institucional** como botón principal de acceso (`bg-unsch-garnet` / estilo primario) y mantiene **Correo electrónico y contraseña** como alternativa visible y accesible en la misma pantalla sin exigir contraseña temporal para D09.
  - Cuando existe un código seguro de error de acceso en la redirección de retorno (p. ej. `/?auth_error=institutional_access_denied`), lee el código contra un mapa cerrado de mensajes comprensibles en español sin enumerar cuentas ajenas y limpia la query con `window.history.replaceState`.
- **Callback `/api/auth/callback/google` en `session-worker.ts` y `better-auth.adapter.ts`:**
  - Retirar `exposeInQaResponse` de las respuestas HTTP públicas: **nunca devolver JSON técnico (`trace`, `correlationId`, códigos internos) ni detalles de error al navegador en `/api/auth/callback/google`**.
  - Ante cualquier fallo o rechazo controlado del callback OAuth (`invalid_request`, cancelación de consentimiento `error=access_denied` desde Google con `state` presente o ausente sin intercambiar códigos ni crear sesión, fallo de state/OIDC/D07/D08/D09 o error interno), redirigir mediante `302` (`Cache-Control: private, no-store`) únicamente a `${origin}/?auth_error=<codigo_cerrado>` con los cuatro códigos cerrados aprobados en **DN-03**: `institutional_access_denied`, `oauth_state_invalid`, `auth_unavailable`, `oauth_cancelled`. Registrar el diagnóstico completo **saneado** solo en logs del servidor (`console.error` sin URLs, `state`, códigos OAuth, tokens, cookies, contraseñas, correos ni secretos).

### 7. Plan de pruebas de aceptación G01–G15 por nivel de evidencia

| Caso | Escenario | Sintética (`vitest`) | PostgreSQL aislado (`sql.test`) | Aceptación real QA |
| --- | --- | --- | --- | --- |
| G01 | Primera activación estudiante autorizado | Mock OIDC + DBAdapter | Transacción real con rol runtime | Estudiante real `@unsch.edu.pe` en Neon/Workers QA |
| G02 | Primera activación docente autorizado | Mock OIDC + DBAdapter | Transacción real con rol `teacher` | Docente real o cuenta QA con rol `teacher` |
| G03 | Acceso posterior mediante Google (Ruta A) | Reingreso tras G01/G02 | Segundo callback usa Ruta A sin D09 | Segundo login real conserva UUID |
| G04 | Usuario institucional sin autorización D09 | Rechazo sin crear filas | Cero inserciones en `auth_*` | Cuenta `@unsch.edu.pe` sin autorización denegada |
| G05 | Cuenta personal no institucional (`gmail.com`, sin `hd`) | Rechazo en `google-oidc` | Sin consulta de activación | Cuenta Gmail personal rechazada |
| G06 | Autorización D09 expirada (`expires_at <= now`) | Reloj/estado expirado | `expires_at <= clock_timestamp()` rechazada | Prueba controlada QA con vencimiento |
| G07 | Autorización D09 revocada (`revoked_at IS NOT NULL`) | Autorización revocada | `revoked_at` rechazada en transacción | Revocación previa en Neon QA deniega acceso |
| G08 | Activaciones concurrentes de la misma identidad | Doble callback con barreiras | Dos `Pool` independientes compitiendo `FOR UPDATE` | Verificación de 1 único `auth_account` en Neon QA |
| G09 | Identidad Google ya vinculada a otro UUID | `sub` existente en otro UUID | `23505`/check previo rechaza sin alterar UUID | Rechazo confirmado sin modificar vínculo ajeno |
| G10 | Correo coincidente con cuenta con `credential` | Rechazo D09, D08 intacto | Usuario con `credential` bloqueado en D09 | Cuenta D08 previa no se toma por D09 |
| G11 | Conservación de UUID, rol e historial | Verificación de `userId` y `role` | FK de proyectos/tareas intacta para el UUID | Consulta `/api/auth/me` y proyectos existentes |
| G12 | Fallo transaccional sin efectos parciales | Error inyectado antes de `COMMIT` | `ROLLBACK` deja `auth_account` y `consumed_at` intactos | Verificación de consistencia en fallo simulado |
| G13 | Conservación de login con contraseña y D08 | Suite `google-link.test.ts` + login | Suite `google-link.sql.test.ts` | Login contraseña + D08 siguen operativos en QA |
| G14 | UX principal Google + mensajes sin JSON técnico | `SessionGate.test.tsx` + `session-worker.test.ts` | N/A | Flujo visual real en navegador contra QA |
| G15 | Ausencia de secretos y `trace` en respuestas públicas | Inspección de respuestas y logs | Verificación de logs saneados | Respuestas HTTP/redirecciones en QA sin `trace` ni secretos |

### 8. Decisiones normativas aprobadas (DN-01 a DN-04) y autorizaciones restantes

El propietario aprobó **DN-01–DN-04** y autorizó la implementación D09 (`Nivel D`), `0013`, pruebas `G01–G15` y aplicación/despliegue condicionado en QA (`is488_qa` / `is488-api-qa`):

1. **DN-01 (Aprobada — Opción A):** los usuarios aprovisionados exclusivamente para primera activación Google inician con `auth_user."emailVerified" = false` y pasan a `true` únicamente dentro de la transacción D09 tras verificar criptográficamente la identidad institucional y la autorización administrativa. D07 y D08 permanecen intactos.
2. **DN-02 (Aprobada):** vigencia por defecto de **7 días** y máximo de **30 días** (`expires_at <= issued_at + interval '30 days'`), calculada por servidor, con revocación administrativa y consumo único.
3. **DN-03 (Aprobada):** redirección `302` segura a `${origin}/?auth_error=<codigo_cerrado>` con los códigos cerrados `institutional_access_denied`, `oauth_state_invalid`, `auth_unavailable` y `oauth_cancelled`; mensajes claros en español en `SessionGate.tsx`; manejo seguro de cancelación Google sin intercambiar códigos ni crear sesión; retiro de `trace` y JSON técnico de respuestas públicas.
4. **DN-04 (Aprobada):** CLI administrativa fuera del Worker para aprovisionar usuarios sin contraseña, emitir autorizaciones D09 y revocarlas, sin endpoint público y manteniendo el runtime sin permisos `INSERT`/`DELETE` sobre `auth_activation_authorizations`.
5. **Autorizaciones pendientes tras la entrega en QA:**
   - Validación en producción (separada de QA).
   - Operaciones Git (`commit`, `push`, PR y `merge`) y sincronización/archivo OpenSpec (`Nivel E`).
   - Creación de rama/worktree independiente, instalaciones o pruebas remotas para los componentes del Prompt 08 (`EPIC-009` / `EPIC-010`: caché, CDN/DNS, E2E, k6, escalabilidad, CI/CD).
