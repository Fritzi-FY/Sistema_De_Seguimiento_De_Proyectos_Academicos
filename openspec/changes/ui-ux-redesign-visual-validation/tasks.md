# Tareas: validación final del rediseño UI/UX

La evidencia histórica siguiente registra cambios web acotados, pruebas, validación responsive y capturas temporales. La sección 5 recoge las correcciones y pruebas completadas con la autorización Nivel D concedida. Las capturas usan respuestas GET sintéticas y no validan la API ni la persistencia reales.

## 1. Indicador visual de arrastre Kanban

- [x] 1.1 Mantener el identificador de la columna destino durante `onDragOver`, derivándolo de una tarjeta o zona de columna y pasándolo a `KanbanColumn`. Limpiar el estado al iniciar, cancelar y finalizar el arrastre.
- [x] 1.2 Añadir pruebas focalizadas para destino sobre tarjeta, columna vacía, teclado/puntero donde sea viable, cancelación, finalización y bloqueo durante mutaciones. Verificar que las pruebas fallan si el indicador no se activa o queda obsoleto.

## 2. Diálogos de tareas e integrantes

- [x] 2.1 Reproducir creación y edición de tarea desde sus controles reales; verificar apertura, cierre con Escape y retorno del foco. Si pasan, conservar el código y registrar el resultado; si falla, corregir únicamente el defecto reproducido.
- [x] 2.2 Reproducir alta de integrante con `creatorId === currentUserId`; comprobar apertura, cierre con Escape, retorno del foco y ausencia del control para un colaborador. Corregir solo una falla reproducible.
- [x] 2.3 Añadir o ajustar pruebas de componente para los casos no cubiertos, sin duplicar aserciones ya existentes ni debilitar pruebas.

Verificación de interacción completada el 28-11-2026 con identidad y respuestas sintéticas interceptadas en el navegador. Crear/editar tarea y agregar integrante se abrieron en los cuatro anchos; Escape cerró cada diálogo y el foco regresó al disparador. Las etiquetas de responsables ofrecen un área de interacción de 44 px. No se enviaron mutaciones y esto no valida el backend real. La inspección visual de esas vistas no se considera sustituida por estas pruebas.

## 3. Validación responsive y capturas

- [x] 3.1 Completar la inspección visual en navegador del dashboard, proyectos, detalle con tablero, vista de tareas, integrantes y notificaciones a 320, 390, 768 y 1366 px. Registrar viewport, escenario, overflow de página, solapamientos, controles recortados y navegación.
- [x] 3.2 Corregir únicamente problemas confirmados dentro del rediseño y añadir pruebas focalizadas para los cambios responsive.
- [x] 3.3 Guardar capturas válidas de cada escenario en una ubicación temporal fuera del repositorio, sin sobrescribir ni mover evidencia preexistente; asociar cada captura a su escenario.

Inspección visual en Chrome headless con viewport emulado y respuestas GET sintéticas, completada el 29-11-2026:

| Vista/escenario | 320 px | 390 px | 768 px | 1366 px |
| --- | --- | --- | --- | --- |
| Dashboard | PASS | PASS | PASS | PASS |
| Proyectos | PASS | PASS | PASS | PASS |
| Detalle del proyecto y tablero Kanban | PASS | PASS | PASS | PASS |
| Tareas, vista de lista | PASS | PASS | PASS | PASS |
| Integrantes | PASS | PASS | PASS | PASS |
| Notificaciones | PASS | PASS | PASS | PASS |
| Diálogo de crear tarea | PASS | PASS | PASS | PASS |
| Diálogo de editar tarea | PASS | PASS | PASS | PASS |
| Diálogo de agregar integrante | PASS | PASS | PASS | PASS |

Las 36 capturas principales y 11 complementarias se conservaron fuera del repositorio en el directorio de la sesión `ui-responsive-final-2026-11-29T15-19-45-853Z`. Las principales cubren los nueve escenarios de la matriz en los cuatro anchos; las complementarias muestran el pie de los diálogos de crear/editar tarea en los cuatro anchos y el extremo derecho del Kanban en 320, 390 y 768 px. Los PNG conservan el ancho emulado solicitado. En todas las vistas comprobadas, el ancho de documento coincide con el viewport, sin overflow horizontal de página, colisiones ni controles recortados. El contenido largo, como UUID, se ajusta dentro de sus contenedores. Los botones inferiores de los diálogos largos quedan visibles al desplazar su cuerpo interno.

La tabla de tareas cabe en su contenedor sin desplazamiento horizontal. El tablero sí requiere desplazamiento interno en anchos estrechos; se confirmó con entrada de toque en 320 y 390 px (scrollLeft avanzó 145 px) y rueda horizontal en 768 px (240 px). A 1366 px no requiere desplazamiento adicional. La navegación móvil, las pestañas de tablero/lista y los controles visibles se inspeccionaron durante la navegación por las vistas. No se reprodujo ningún defecto visual que justificara cambios de componentes.

Esta inspección visual es evidencia de navegador, no de pruebas de componentes. Las pruebas unitarias/de componente registradas en 4.1 son evidencia separada y no sustituyen esta matriz. Los datos son sintéticos: notifican dos elementos de ejemplo, no acreditan datos reales ni persistencia. Las solicitudes observadas fueron GET; no hubo excepciones de runtime ni escrituras backend.

## 4. Verificación técnica y límites de integración

- [x] 4.1 Ejecutar las pruebas unitarias/de integración pertinentes y las compuertas existentes: `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check` y `npm run build`. Registrar comandos, salida y fallas reales.
- [x] 4.2 Comprobar de forma no mutante si la API está disponible. Si no está disponible, marcar API y persistencia como bloqueadas y mantener los fixtures limitados a la validación visual.
- [x] 4.3 Antes de cualquier escritura real, verificar el entorno aislado y obtener autorización explícita para el destino, dataset sintético y tratamiento/limpieza. Sin esa confirmación, no enviar mutaciones ni declarar persistencia validada.
- [x] 4.4 Revisar el diff propio separándolo de los cambios preexistentes y confirmar que no se tocaron backend, contratos, esquema ni archivos ajenos al rediseño.

Verificación registrada: las suites completas previas reportaron 248 pruebas compartidas, 749 API y 366 web. Después del ajuste responsive se ejecutaron 53 pruebas web focalizadas, además de typecheck, lint, format check y build, todas satisfactorias. `/api/health` respondió HTTP 200 en los puertos locales 8787 y 5173, pero esto no verifica consultas ni persistencia. El servicio PostgreSQL general está activo en 5432; el puerto aislado 55490 y su directorio de clúster no están disponibles. Los logs PostgreSQL existentes son antiguos y muestran recuperación interrumpida, archivos faltantes y un directorio de base de datos inválido; no permiten atribuir causalidad al HTTP 500 histórico. No se ejecutaron recuperación, migraciones ni escrituras.

## 5. Trazabilidad y regresiones del cierre

- [x] 5.1 Añadir escenarios delta sin duplicar requisitos canónicos para dashboard/métricas, vencimientos a siete días, búsqueda/filtros de proyectos y preferencia local de tema.
- [x] 5.2 Actualizar el diseño para reflejar la matriz visual final y describir las capturas externas sin rutas absolutas locales.
- [x] 5.3 Corregir `AppShell.tsx` y probar que seleccionar Proyectos desde otra vista muestra la lista después de haber seleccionado un proyecto, y que seleccionar un proyecto desde la lista abre su detalle.
- [x] 5.4 Refrescar la referencia temporal en `DashboardView.tsx` como máximo cada 60 segundos mientras está visible y al recuperar visibilidad; probar las transiciones de métricas en ambos límites de vencimiento y al recuperar visibilidad.
- [x] 5.5 Ejecutar pruebas focalizadas, compuertas requeridas y `openspec validate ui-ux-redesign-visual-validation --strict --no-interactive`; registrar resultados reales sin afirmar persistencia ni backend validados.

Verificación local: AppShell 9 pruebas y DashboardView 38 pruebas aprobadas; suite web 369 pruebas en 43 archivos aprobadas. `npm run typecheck`, `npm run lint`, `npm run format:check` y `npm run build -w @is488/web` finalizaron con código 0. OpenSpec 1.7.0 validó el cambio en modo estricto y `git diff --check` finalizó con código 0. Vitest informó avisos React `act` en la nueva prueba de navegación; el build informó dos avisos de anotaciones de Zod. La primera ejecución focalizada en el entorno aislado no inició por acceso denegado de esbuild; la repetición fuera de ese aislamiento pasó. Estas pruebas no validan backend ni persistencia reales.

Revisión posterior: las delta specs y el diseño documentan 5.1 y 5.2; la matriz y las 47 capturas corresponden a la evidencia histórica indicada arriba y no fueron inspeccionadas nuevamente. El fallo de lectura de tema inicia en modo sistema y el fallo de escritura conserva la selección en memoria. La prueba de navegación aisló el detalle y aprobó sin avisos `act`; las pruebas focalizadas de tema aprobaron 14 casos y AppShell 9.

## 6. Ciclo de vida del resumen de notificaciones

- [x] 6.1 Conectar la suspensión y la identidad de sesión al resumen del dashboard; cancelar solicitudes y descartar respuestas obsoletas en carga y reintento, sin cambios API ni de datos.
- [x] 6.2 Probar sesión suspendida al montar, suspensión con solicitud pendiente, cierre con datos visibles, recuperación de sesión válida y respuesta tardía de otra identidad; comprobar solicitudes y contenido visible.
- [x] 6.3 Ejecutar pruebas focalizadas de Dashboard y AppShell; si pasan, suite web, typecheck, lint, formato, build y validación OpenSpec. Registrar resultados reales.

Pruebas focalizadas locales: 60 pruebas aprobadas en DashboardView, AppShell y AppShell.notifications; incluyen cancelación de carga y reintento, recuperación, cierre y respuesta tardía. Las llamadas se simulan; no validan backend ni persistencia.

Verificación de la ampliación: suite web 376 pruebas en 43 archivos aprobada; typecheck, lint, format check y build web finalizaron con código 0. OpenSpec 1.7.0 validó el cambio en modo estricto. El build informó dos avisos de anotaciones de Zod que Rollup descartó.

## 7. Respuestas 401 obsoletas

- [ ] 7.1 Coordinar una comprobación de `/api/auth/me` posterior a cada 401 protegido no abortado; emitir `identity:unauthorized` solo si se confirma que no hay sesión válida. Cancelar comprobaciones invalidadas o que excedan el timeout, descartar sus resultados y mantener recuperables los errores de red, 5xx y respuestas no válidas. Coordinar 401 concurrentes sin identificar inequívocamente la sesión de origen de cada solicitud.
- [ ] 7.2 Probar con el cliente HTTP real y transporte simulado un 401 tardío de A tras cambiar a B, también sin señal, y dos sesiones consecutivas del mismo usuario; comprobar que una sesión vigente confirmada permanece activa y que un 401 confirmado de la sesión vigente emite el evento. Cubrir revalidación, concurrencia, cancelación, errores recuperables y reintento explícito del resumen después de su 401.
- [ ] 7.3 Ejecutar pruebas focalizadas, suite web, typecheck, lint, formato, build y OpenSpec estricto; registrar resultados reales y mantener pendientes las comprobaciones sin evidencia correspondiente al estado actual.

Verificación posterior de la ampliación 401 registrada en esta sesión: la suite web ejecutada mediante la API de Vitest, con configuración en memoria y caché desactivada, aprobó 399 pruebas en 44 archivos (código 0), incluidas 22 pruebas de `SessionGate.stale-401.test.tsx`. `rtk proxy npm run typecheck` y `rtk proxy npm run lint` terminaron con código 0. OpenSpec 1.7.0, ejecutado con `validate --all --strict`, validó 7 especificaciones y 6 cambios, sin fallos (código 0); `rtk proxy git diff --check` terminó con código 0 y avisos de conversión LF a CRLF. Las pruebas usan transporte simulado y no validan backend ni persistencia reales. Los resultados de las secciones 4 a 6 son históricos; el formato y el build para el estado actual no quedan acreditados por esta verificación posterior.
