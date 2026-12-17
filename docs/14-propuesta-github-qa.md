# Propuesta de protección GitHub y entrega QA

## Actualización autorizada: propietario único

El propietario autorizó adaptar la política para desarrollo individual. La integración sigue requiriendo PR hacia `main`, los cinco checks para el SHA definitivo y revisión humana del propietario; se mantienen la protección de la rama y la prohibición de force push. La revisión independiente ya no es obligatoria para este caso y no debe presentarse como realizada. El propietario debe revisar el cambio y registrar personalmente en un comentario del PR, antes del merge, la línea exacta `IS488 OWNER REVIEW APPROVED <SHA-completo-del-head>` con el SHA de 40 caracteres efectivamente revisado. La compuerta CD comprueba la identidad del propietario y autor, el SHA y que el comentario no sea posterior al merge. Una modificación del head exige una nueva revisión y constancia. Esta constancia no sustituye las pruebas ni la autorización humana del despliegue QA. El environment conserva su revisor y sus restricciones de rama; en el escenario de propietario único se permite que esa persona apruebe la ejecución.

Los párrafos siguientes describen la propuesta original y su preparación histórica; esta actualización prevalece sobre la exigencia anterior de una segunda persona.

Estado: propuesta para revisión; no se ha aplicado configuración, publicado código ni desplegado esta versión. El repositorio `Fritzi-FY/Sistema_De_Seguimiento_De_Proyectos_Academicos` es público. GitHub documenta reglas de rama y protección de ambientes con revisores para repositorios públicos en GitHub Free: [reglas de repositorio](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets) y [ambientes](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments). La disponibilidad efectiva de las opciones y de las personas revisoras debe comprobarse durante la configuración.

## Cambios propuestos

1. Crear un ruleset activo para `main`, sin excepciones habituales: exigir pull request, al menos una aprobación de otra persona y descartar aprobaciones obsoletas. Impedir la eliminación y los pushes directos. Exigir los siguientes checks, seleccionando los contextos reales cuando aparezcan en GitHub:
   - `Validate OpenSpec Specifications`
   - `Code Quality and Build Gates`
   - `PostgreSQL ephemeral integration (25 SQL cases)`
   - `Secret Scan, Dependency Audit, and OpenAPI/Cache Contracts`
   - `Consolidated Playwright E2E (PostgreSQL 18 + Workerd/SessionFetch)`
2. Crear el environment `qa`, exigir al menos un revisor autorizado y deshabilitar la autoaprobación cuando esté disponible. En deployment branches, permitir únicamente ramas protegidas. Al quedar `main` como única rama protegida elegible, solo `main` podrá solicitar el despliegue; si después se protegen otras ramas, revisar la política y la compuerta, que también exige `main` explícitamente.
3. Guardar en el environment `qa` los secretos `CLOUDFLARE_API_TOKEN` y `CLOUDFLARE_ACCOUNT_ID`. El segundo es un identificador de cuenta, no una credencial, pero el workflow actual lo consume como secreto. No se requiere ninguna variable de GitHub Actions adicional. `GITHUB_TOKEN` lo proporciona GitHub automáticamente. `OPENROUTER_API_KEY`, `AUTH_SECRET`, `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` permanecen como secretos del Worker QA; no se duplican en GitHub.
4. Crear una credencial de API dedicada a CI/CD, nunca el token OAuth personal de Wrangler. Cloudflare documenta el rol **Editor** con alcance al Worker existente `is488-api-qa`: [roles y permisos de Workers](https://developers.cloudflare.com/workers/authorization/workers/). Conceder solo ese alcance y los permisos adicionales que se demuestren imprescindibles para assets o Hyperdrive, sin acceso a producción. El conjunto mínimo efectivo debe verificarse mediante un intento QA autorizado; no se ha demostrado que el rol por sí solo baste para todos los bindings.
5. Publicar la rama mediante commit, push y PR sujetos a autorización separada. Exigir revisión independiente y checks antes de considerar una integración. Este documento no autoriza merge. El workflow candidato solo despliega el SHA aprobado que sea el `main` actual; por tanto, sin una integración autorizada el despliegue automático permanecerá bloqueado.
6. Tras la autorización de despliegue QA, el environment exige aprobación, se comprueba la huella del bundle y assets y se ejecuta `scripts/smoke-check.mjs` contra la URL QA fija. El registro sanitizado asocia SHA, huella SHA-256, versión del Worker y deployment. Un intento ya registrado para el mismo SHA exige reconciliación antes de repetirlo; una falla posterior al despliegue no debe tratarse como ausencia de despliegue.

La compuerta programada también exige resultados exitosos de `ci.yml` y `security-and-contracts.yml` para el SHA de `main` y de `e2e.yml` para el último SHA aprobado del PR. Debe validarse en GitHub que los nombres de checks y metadatos disponibles coincidan con las API utilizadas. El YAML y pruebas locales de la compuerta no demuestran ejecución exitosa en Actions.

## Estado observado

El 17 de diciembre de 2026, la consulta de la rama reportó que `main` no estaba protegida y no devolvió reglas activas; no se listaron secretos del repositorio y solo se observó el ambiente `copilot`. No se modificaron estas configuraciones. La clave OpenRouter fue configurada por el propietario en el Worker QA; su valor no se solicitó ni se inspeccionó.

## Pasos del propietario para las credenciales

Una vez creado y protegido el environment `qa` en GitHub:

1. En el panel de Cloudflare, crear un **API token dedicado** para automatización, con rol **Workers Editor** limitado al Worker existente `is488-api-qa`. Añadir solo permisos estrictamente necesarios si la ejecución QA demuestra que los bindings los requieren. No reutilizar el token OAuth de Wrangler ni conceder acceso a producción.
2. En el repositorio GitHub abrir **Settings → Environments → qa → Environment secrets**. Usar **Add secret** para crear `CLOUDFLARE_API_TOKEN` con el token dedicado y, de igual forma, `CLOUDFLARE_ACCOUNT_ID` con el identificador de la cuenta Cloudflare. El ID se encuentra en el panel de la cuenta de Cloudflare. Introducir ambos directamente en GitHub, sin enviarlos por chat ni pegarlos en archivos o logs.
3. Incorporar una persona distinta del autor con permisos suficientes para revisar el PR y designar revisor del environment. En la consulta de preparación solo figuraba el propietario como colaborador; una revisión independiente no puede darse por satisfecha con esa cuenta únicamente.

La disponibilidad del rol limitado al Worker y los permisos efectivos para los bindings deben comprobarse en el panel y en el primer intento QA autorizado. No se han creado los secretos ni el environment desde esta sesión.
