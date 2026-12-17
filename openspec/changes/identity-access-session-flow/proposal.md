## Why

La API y el frontend aún identifican usuarios mediante cabeceras y UUID sintéticos. La persistencia integrada en `f42dc0d` no acredita autenticación institucional. Se necesita el primer recorrido real de acceso sin confiar en identidad o roles enviados por el navegador.

Esta propuesta conserva las dos vías obligatorias de ADR-004: Google OAuth institucional y correo/contraseña con verificación. Aporta un flujo demostrable de identidad, sesión y autorización, sin reabrir las verificaciones aprobadas de persistencia.

## What Changes

- Una identidad interna UUID, separada de credenciales y de identidades externas; roles concedidos exclusivamente por una fuente del servidor.
- Inicio de sesión local con correo verificado y entrada federada Google, sobre el mismo contrato de sesión, usuario actual y cierre.
- Vinculación explícita de identidades con prueba de control de ambas vías; ninguna unión por correo ni promoción por dominio.
- Sesión persistente validada en servidor, cookies seguras, expiración, revocación, protección CSRF y respuestas privadas sin caché compartida.
- Pantalla de acceso y barrera de sesión en React, sin identidad dev en el modo autenticado; protección real en todas las rutas privadas de API.
- Esquema aditivo mediante el migrador vigente, adaptadores de identidad/correo/sesión y pruebas focalizadas SQL, contrato y E2E de acceso.
- Google institucional exige ID token verificado, correo verificado con dominio exacto `unsch.edu.pe` y claim `hd` obligatorio del mismo dominio normalizado; firma, issuer, audiencia, vigencia, nonce, state y PKCE se validan en backend. La política estricta de `hd` fue confirmada por el propietario.
- Google permanece deshabilitado por defecto; su integración, el consumo único del estado, la identidad federada y la vinculación segura siguen pendientes. No hay registro público, unión por correo ni concesión de roles por claims; se conservan correo/contraseña y el máximo absoluto de ocho horas.
- Se distinguirán evidencia sintética, PostgreSQL local real y aceptación separada de Google, Neon y Workers/Hyperdrive. No incluye credenciales reales, despliegue, adopción definitiva de tecnologías provisionales ni modificación de actores históricos.

### Primer incremento recomendado

Primero, una vertical local completa para cuentas preautorizadas de prueba: verificar correo con un buzón fake explícito de desarrollo, entrar con contraseña, consultar `GET /api/auth/me`, abrir la aplicación protegida, mantener la sesión al recargar y cerrarla con revocación confirmada. Incluye expiración, denegaciones y roles provenientes del servidor. Requiere antes un spike acotado de una biblioteca madura; Better Auth sigue siendo candidato, no decisión definitiva.

Después, dentro de este mismo cambio, conectar Google y la vinculación usando los mismos puertos y la misma sesión. El flujo local no se elimina al habilitar Google. Una demo sintética no se declara aceptación de correo real, Google UNSCH o Workers/Hyperdrive.

## Capabilities

### Modified Capabilities

- `identity-access`: identidad dual, sesión completa, UUID interno, concesión de roles y protección API/frontend.

## Impact

Cambios previstos en contratos/puertos compartidos, casos de uso de acceso, adaptadores HTTP/PostgreSQL/correo/proveedor, composición y frontend. Migración aditiva siguiente al catálogo 0001–0004; sin cambiar migraciones aplicadas, proyectos, membresías, tareas ni historia.

Para la federación pendiente, el manifiesto observado alcanza 0009: una migración aditiva candidata 0010 requiere comprobar de nuevo el catálogo antes de implementarla. Identificadores OAuth duplicados, unicidad federada y consistencia de consumo requieren evaluación y pruebas SQL aisladas. La revisión técnica de alternativas antecede cualquier autorización D.

La autorización posterior permite exclusivamente el spike local sintético, instalar una versión estable exacta y sus dependencias indispensables en este worktree. Se ensayó Better Auth 1.7.14 con Kysely 0.29.7, sin actualizar versiones preexistentes. No autoriza el flujo definitivo, servicios externos, despliegue, Git de escritura ni archivo de OpenSpec. La especificación canónica permanece intacta. El nombre `feature/identity-access` es el solicitado expresamente por el usuario; los worktrees previos se preservan.

Costo: esta planificación no genera gasto. El incremento sintético puede usar herramientas ya disponibles y correo fake. Correo real, OAuth y validación remota quedan condicionados a credenciales, cuotas y autorización específica; no se promete US$0 de servicios aún no seleccionados.

## Decisiones confirmadas y resultado del spike

El usuario aprobó cuentas sintéticas preautorizadas mediante herramienta local, sin registro público; solo correos incluidos en esa provisión; roles concedidos por una autoridad administrativa explícita del servidor, sin autoasignación. Sesión máxima de 8 horas, revocable al cerrar, sin renovación del plazo absoluto ni “recordarme”. No se aprobó un timeout adicional de inactividad.

El [informe del spike](../../../evidence/identity-access-spike/README.md) registra 14 comprobaciones satisfactorias en PostgreSQL y workerd locales, con navegador Chrome real aislado. Better Auth encaja para continuar la vertical local con las adaptaciones documentadas; sigue sin constituir aceptación de Google, correo real o Hyperdrive remoto. La implementación definitiva requiere autorización propia; no necesita nuevas credenciales para continuar las pruebas sintéticas.

Credenciales solo cuando se ensayen proveedores reales: origen/callback exactos; cliente OAuth Google y secreto por entrada segura, más una cuenta institucional de prueba controlada por el usuario; proveedor de correo, remitente verificado y credencial limitada. El secreto de sesión se generará y custodiará al implementar. El primer ensayo sintético no necesita esas credenciales, una contraseña institucional, permisos amplios ni una base remota nueva.

## Ampliación aprobada conceptualmente: acceso institucional directo D09 (solo QA)

El propietario confirmó que la vinculación D08 con contraseña funciona en QA con Google real y aprobó conceptualmente **D09**: permitir primera activación y acceso directo mediante Google institucional para usuarios expresamente preautorizados con activación pendiente, sin contraseña inicial obligatoria ni registro público, manteniendo **D08** para cuentas con credenciales previamente establecidas y conservando UUID, roles, permisos e historial.

- **Alcance en este cambio:** formalizar la especificación, el diseño técnico, la migración aditiva candidata `0013` (descrita pero no creada ni aplicada), la estrategia de aprovisionamiento administrativo, los ajustes de experiencia de usuario (Google como vía principal, mensajes seguros sin JSON técnico ni trazas diagnósticas públicas) y el plan de pruebas `G01–G15`, exclusivamente para QA.
- **Compuerta:** la aprobación conceptual de D09 y esta actualización documental (Nivel C) no autorizan crear/aplicar la migración `0013`, modificar código ni desplegar hasta obtener revisión y autorización explícita (Nivel D / SQL / QA).
- **Costo:** formalizar D09 no añade gasto recurrente; reutiliza PostgreSQL/Neon QA, Workers/Hyperdrive y el cliente Google OAuth ya configurados en QA.
