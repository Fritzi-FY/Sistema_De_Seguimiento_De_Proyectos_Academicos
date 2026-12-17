# Delta de especificación: tableros y tareas

## ADDED Requirements

### Requirement: Indicador visual del destino Kanban

El tablero SHALL identificar visualmente la columna válida que recibirá una tarea mientras se arrastra con puntero o teclado. El indicador SHALL retirarse al confirmar o cancelar el movimiento y no SHALL modificar el destino ni el orden persistido por sí mismo.

#### Scenario: Arrastre sobre una columna vacía

- **GIVEN** una tarea movible y una columna vacía del mismo tablero
- **WHEN** la tarea se arrastra sobre esa columna con puntero o teclado
- **THEN** la columna SHALL mostrar el indicador visual de destino
- **AND** el anuncio accesible SHALL identificar la columna de destino
- **AND** el indicador SHALL desaparecer al confirmar o cancelar el movimiento

#### Scenario: Arrastre sobre una tarjeta de otra columna

- **GIVEN** una tarea movible y una tarjeta en otra columna del mismo tablero
- **WHEN** la tarea se arrastra sobre esa tarjeta
- **THEN** SHALL indicarse visualmente la columna que contiene la tarjeta
- **AND** el indicador SHALL desaparecer al confirmar o cancelar el movimiento

#### Scenario: Movimiento bloqueado

- **GIVEN** una escritura de tablero pendiente o una operación que bloquea movimientos
- **WHEN** se intenta iniciar o completar un arrastre
- **THEN** el tablero SHALL conservar los bloqueos existentes
- **AND** no SHALL mostrar un destino activo ni cambiar el orden de las tareas

### Requirement: Diálogos accesibles de creación y edición de tareas

El tablero SHALL abrir el diálogo correspondiente al activar el control de creación o edición de una tarea. Cada diálogo SHALL poder cerrarse con Escape cuando no haya una escritura pendiente y SHALL devolver el foco al control que lo abrió.

#### Scenario: Abrir y cerrar diálogo de creación

- **GIVEN** un miembro autorizado en un tablero cargado
- **WHEN** activa «Agregar tarea»
- **THEN** SHALL aparecer el diálogo «Nueva tarea» con el foco dentro del diálogo
- **WHEN** pulsa Escape sin una escritura pendiente
- **THEN** el diálogo SHALL cerrarse y el foco SHALL volver al control «Agregar tarea» activado

#### Scenario: Abrir y cerrar diálogo de edición

- **GIVEN** un miembro autorizado en un tablero con una tarea
- **WHEN** activa «Editar tarea» en esa tarjeta
- **THEN** SHALL aparecer el diálogo «Editar tarea» con los datos de esa tarea
- **WHEN** pulsa Escape sin una escritura pendiente
- **THEN** el diálogo SHALL cerrarse y el foco SHALL volver al control «Editar tarea» activado
