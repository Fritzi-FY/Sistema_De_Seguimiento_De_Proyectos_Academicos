# Propuesta: validación final del rediseño UI/UX

## Problema

La inspección de solo lectura de `feature/ui-ux-redesign` encontró que `KanbanColumn` ya contiene un estilo para la columna destino, pero `KanbanBoard` no le proporciona el estado que lo activa. Por ello, el indicador visual de destino no puede aparecer durante el arrastre. La prueba visual previa de los modales de tarea e integrante no llegó a confirmar su apertura: el clic automatizado quedó interceptado por el encabezado sticky y el intento alternativo no reprodujo el flujo. No se ha demostrado un defecto de implementación en esos modales.

También falta validar las vistas en 320, 390, 768 y 1366 px, y realizar una pasada funcional completa con resultados reproducibles. La API local no estaba disponible en la sesión visual anterior, de modo que sus fixtures no acreditan integración ni persistencia real.

La revisión final encontró además que el comportamiento de dashboard, la búsqueda/filtros de proyectos y la preferencia de tema ya implementados no tenían requisitos trazables en este cambio. También identificó que el dashboard conservaba una referencia de tiempo fija desde el montaje y que volver a Proyectos desde otra vista podía reabrir el detalle previamente seleccionado.

## Valor académico

Completar estas verificaciones y hacer visible el destino de arrastre ayuda a demostrar que el flujo académico de tareas es comprensible, accesible y utilizable en varios tamaños de pantalla, sin confundir pruebas de interfaz con evidencia de persistencia.

## Alcance

Incluye:

- Conectar el estado de destino activo del Kanban con el indicador visual ya definido y cubrir inicio, destino, finalización y cancelación.
- Reprobar apertura, cierre por Escape y retorno de foco de creación/edición de tarea y alta de integrante, usando un proyecto de prueba donde la identidad sea creadora.
- Probar dashboard, proyectos, tablero, lista de tareas y notificaciones a 320, 390, 768 y 1366 px. Corregir únicamente defectos confirmados y directamente relacionados con el rediseño.
- Especificar los resúmenes de dashboard y la regla de vencimientos a siete días, la búsqueda/filtros locales de proyectos y la preferencia persistente de tema.
- Al seleccionar Proyectos desde otra vista, mostrar la lista; conservar la navegación al detalle iniciada desde un proyecto.
- Actualizar la referencia temporal del dashboard en un máximo de 60 segundos mientras está visible y al recuperar visibilidad; cubrir ambos comportamientos con pruebas de regresión.
- Proteger el resumen de notificaciones del dashboard durante la suspensión, el cierre y los cambios de sesión, sin modificar API ni persistencia.
- Impedir que un 401 de una solicitud obsoleta del resumen invalide una sesión posterior, preservando el manejo global de 401 vigente.
- Ejecutar pruebas y compuertas frontend existentes, y conservar capturas nuevas fuera del repositorio.
- Comprobar disponibilidad de la API. Si no está disponible, marcar integración y persistencia como bloqueadas, sin representarlas mediante fixtures.

Quedan fuera:

- Cambios en API, contratos compartidos, esquema, persistencia o autenticación.
- Refactorizaciones o cambios visuales ajenos a los defectos reproducidos.
- Cambios en trabajo preexistente no revisado, archivos de evidencia existentes, ramas, commits, merge, push o despliegue.
- Escrituras en bases persistentes hasta confirmar un destino aislado y los datos permitidos para la prueba.

## Impacto

- Capacidad `boards-tasks`: indicador del destino Kanban y validación de los diálogos de tarea.
- Capacidad `projects-teams`: validación del diálogo para agregar integrante según permisos.
- Capacidad `audit-notifications-reporting`: resúmenes informativos del dashboard, sin ampliar el alcance de datos autorizados.
- Capacidad `ui-preferences`: preferencia local de tema claro, oscuro o del sistema.
- Cambios de código previstos únicamente en la interfaz web y sus pruebas existentes, después de autorización Nivel D.
- Dependencias y servicios nuevos: ninguno.
- Costo incremental previsto: US$0.
- Los fixtures se permiten solo para observación visual. No constituyen prueba de API ni de persistencia.
- La validación real que escriba datos se detendrá hasta confirmar que el entorno es aislado y que los datos sintéticos y su tratamiento están autorizados.

## Compuerta

La planificación y las delta specs son Nivel C. El usuario autorizó Nivel D y se implementaron las correcciones y pruebas de navegación y dashboard; el cierre formal y la integración siguen pendientes. Se autorizó la instalación global de OpenSpec 1.7.0 según CI; no se autorizaron escrituras backend, PostgreSQL, cambios de rama, staging, commits, publicación ni despliegue.
