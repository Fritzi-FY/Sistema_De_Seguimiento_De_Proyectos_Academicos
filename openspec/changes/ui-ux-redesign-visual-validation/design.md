# Diseño: validación final del rediseño UI/UX

## Enfoque

El cambio se mantiene en el cliente web existente y modifica la coordinación de autenticación del cliente ante respuestas 401. No altera dominio, casos de uso, puertos, endpoints, backend, contratos compartidos ni esquema de datos.

### Indicador del Kanban

`KanbanBoard` derivará la columna destino de `over` durante `onDragOver`: si el destino es una tarea, usará la columna de esa tarea; si es una zona de columna, usará esa columna. Pasará ese identificador a `KanbanColumn` para activar el indicador ya presente mediante `isDropTarget`. Limpiará el estado al iniciar otro movimiento, cancelar o finalizar. El servicio de movimiento y su confirmación/rollback no cambian.

El borde resaltado existente señala la zona que recibirá la tarea, por lo que cumple una función de orientación espacial y no añade decoración ni una nueva paleta.

### Diálogos y permisos

Se reutilizan `Dialog` y `useOverlayA11y`, además de los controles y guardas actuales. La primera validación reproducirá los flujos desde los controles reales con la identidad correcta. El alta de integrante requiere que `project.creatorId` coincida con la identidad activa. Solo se modificará implementación si la reproducción demuestra una falla; cualquier hallazgo fuera de este alcance requiere revisar el plan.

### Responsive y evidencia

Se revisarán dashboard, lista de proyectos, detalle de proyecto con tablero, lista de tareas y notificaciones a 320, 390, 768 y 1366 px. El scroll horizontal confinado al tablero Kanban o a una tabla no se clasificará como overflow de página si permanece contenido y operable. Los cambios responsive, de existir, se limitarán a estilos/componentes del rediseño.

Las capturas nuevas se guardarán en una ubicación temporal fuera del repositorio. Las capturas y evidencia sin seguimiento existentes no se reemplazarán ni moverán.

### Estado de la validación responsive

Las mediciones DOM registradas el 28-11-2026 cubrieron dashboard, proyectos, detalle con tablero, vista de tareas, integrantes y notificaciones a 320, 390, 768 y 1366 px, usando identidad y respuestas sintéticas interceptadas; no se enviaron mutaciones. Reportaron el ancho de viewport solicitado y ausencia de overflow horizontal de página. El Kanban y la tabla mantienen desplazamiento horizontal en sus propios contenedores; la tabla de tareas a 320 px midió 271 px visibles y 285 px de contenido con `overflow-x: auto`. Estas mediciones no demuestran ausencia de solapamientos, recortes ni problemas de legibilidad.

La inspección visual final registrada en `tasks.md` se completó el 29-11-2026 con Chrome headless, viewports emulados y respuestas GET sintéticas. La matriz cubre nueve vistas y diálogos en 320, 390, 768 y 1366 px. Se registraron 47 capturas PNG: 36 principales y 11 complementarias. El registro informa ausencia de overflow horizontal de página, colisiones y controles recortados; el scroll horizontal del Kanban permanece confinado a su contenedor en anchos estrechos. Las capturas son evidencia de interfaz con datos sintéticos; no validan API, persistencia ni escrituras.

Las 47 capturas se conservaron en una ubicación externa al repositorio, dentro del directorio de archivos de la sesión de validación identificado como `ui-responsive-final-2026-11-29T15-19-45-853Z`. No se movieron ni sobrescribieron. Esta referencia descriptiva evita depender de una ruta absoluta local; las capturas no forman parte del PR por defecto.

Los inputs y selects medidos alcanzaron 44 px; las casillas de responsables miden 20 px y su etiqueta clicable 44 px de alto. Los diálogos de tarea e integrante se inspeccionaron visualmente a 320, 390 y 1366 px; a 768 px se inspeccionó visualmente el diálogo de tarea. Se midieron los límites de ambos diálogos en los cuatro anchos y quedaron dentro del viewport. Las pruebas de interacción confirmaron apertura, cierre con Escape y retorno del foco. El drawer permitió navegar y cerrarse a 320, 390 y 768 px. La inspección visual final de 1366 px y el conjunto de capturas externas se completaron según la matriz registrada en `tasks.md`. La respuesta HTTP 503 usada para revisar el estado de salud fue simulada y no representa un fallo actual del servicio.

### Frontera de validación API

La comprobación de disponibilidad puede ser de solo lectura. Fixtures del navegador sirven exclusivamente para evaluación visual. Las mutaciones reales requieren un entorno de prueba aislado y autorización explícita del destino y los datos permitidos. Si la API está caída o el destino no está confirmado, la integración y persistencia quedan bloqueadas, sin escrituras alternativas.

En la comprobación del 28-11-2026, `/api/health` respondió HTTP 200 en los puertos locales 8787 y 5173. El servicio PostgreSQL general estaba activo en 5432, pero no se utilizó como destino de prueba; el puerto aislado 55490 estaba cerrado y el directorio exclusivo esperado no existía. Los logs PostgreSQL disponibles son antiguos (hasta el 06-11-2026) y registran recuperación tras cierre interrumpido, ausencia de `global/6100` y un `base/20965` inválido. El log API disponible es aún más antiguo (28-10-2026). Ninguno permite atribuir causa al HTTP 500 histórico, que no se reprodujo. El middleware global de persistencia precede a `/api/health`, pero el éxito actual del endpoint no prueba conectividad ni persistencia SQL. No se inició, reparó ni migró ningún clúster.

## Pruebas

- Unitarias existentes o nuevas para transición del destino Kanban y limpieza en confirmación/cancelación.
- Pruebas de componentes para abrir/cerrar diálogos, Escape, retorno del foco y control de permisos del creador.
- Inspección en navegador para todas las vistas y anchos solicitados, registrando resultado y captura cuando corresponda.
- Tras Nivel D, ejecutar pruebas unitarias/de integración pertinentes, `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check` y `npm run build`, reportando la salida real. No se instalarán dependencias.

## Decisiones y límites

- Confirmado: React, TypeScript, Vite, Tailwind, primitivas UI comunes y dnd-kit existentes.
- Confirmado: conservar el diseño de `docs/10-ui-ux-system.md` y el indicador definido en `KanbanColumn`.
- No se introduce una biblioteca E2E ni otro paquete.
- La opción de tema se persiste en el almacenamiento local del navegador, no en API ni en la base de datos. Si falla la lectura inicial, se usa el tema del sistema; si falla una escritura, la selección manual permanece en memoria durante la sesión sin garantía de persistencia tras recargar.
- Las estadísticas del dashboard usan solo el conjunto de proyectos ya cargado y autorizado. Su referencia temporal se refresca como máximo cada 60 segundos mientras la pestaña está visible y al recuperar visibilidad; no introduce consultas ni mutaciones backend.
- Al seleccionar Proyectos desde otra vista se muestra la lista; seleccionar un proyecto desde ella abre su detalle.
- El resumen de notificaciones recibe el estado de suspensión y la identidad activa. No consulta mientras la sesión está suspendida; al suspender o cambiar de identidad oculta los datos anteriores, cancela la solicitud mediante `AbortSignal` y descarta cualquier respuesta obsoleta, incluso si el proveedor no respeta la cancelación. Tras una suspensión ordinaria, recuperar la sesión permite volver a cargar el resumen. Si el propio resumen devuelve 401 y la identidad sigue siendo válida, se conserva un error recuperable y solo se vuelve a consultar mediante reintento explícito; recuperar la identidad no implica necesariamente recargar el resumen. El reintento sigue las mismas guardas y no altera API ni contratos compartidos.
- Ante un 401 protegido no abortado, fuera del modo de identidad de desarrollo, `apiFetch` emite `identity:verify-unauthorized` y devuelve la respuesta original. `SessionGate` coordina una comprobación posterior mediante `/api/auth/me`; solo emite `identity:unauthorized` si esa comprobación confirma que no existe una sesión válida. Las comprobaciones concurrentes se coordinan y, si llega otro 401 durante una comprobación, se realiza una posterior. Errores de red, respuestas 5xx o no válidas y timeout mantienen un estado recuperable con reintento. La comprobación usa `AbortSignal` y se cancela al vencer el timeout o invalidarse su contexto. Un 401 antiguo sin señal abortada puede provocar una revalidación de la sesión vigente: no se identifica inequívocamente la sesión de origen de cada solicitud. Los resultados de comprobaciones invalidadas no se aplican a un contexto nuevo.
- La lista de proyectos aplica búsqueda y estado sobre los proyectos ya recibidos; no amplía el conjunto autorizado ni sustituye los filtros/paginación del servidor para colecciones grandes.
- No se ha validado persistencia real. La validación responsive final consta en `tasks.md`; la evidencia visual no equivale a integración con API o PostgreSQL.
