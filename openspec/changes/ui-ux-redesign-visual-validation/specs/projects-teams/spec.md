# Delta de especificación: proyectos y equipos

## ADDED Requirements

### Requirement: Project list navigation

Selecting Projects from another view SHALL show the project list even if a project was previously selected. Selecting a project from the list SHALL open that project's detail.

#### Scenario: Return to the project list and open a detail

- **GIVEN** a user previously selected a project and then navigated to another view
- **WHEN** the user selects Projects
- **THEN** the project list SHALL be shown instead of automatically reopening the previously selected detail
- **WHEN** the user selects a project from the list
- **THEN** the selected project's detail SHALL be shown

### Requirement: Diálogo accesible para agregar integrantes

La vista de proyecto SHALL ofrecer el diálogo para agregar integrantes únicamente al creador del proyecto. El diálogo SHALL cerrarse con Escape cuando no haya una escritura pendiente y SHALL devolver el foco al control que lo abrió.

#### Scenario: El creador abre y cierra el diálogo

- **GIVEN** el creador de un proyecto en su vista de detalle
- **WHEN** activa «Agregar Integrante»
- **THEN** SHALL aparecer el diálogo de alta con el foco dentro del diálogo
- **WHEN** pulsa Escape sin una escritura pendiente
- **THEN** el diálogo SHALL cerrarse y el foco SHALL volver al control «Agregar Integrante»

#### Scenario: Un colaborador no puede abrir el diálogo

- **GIVEN** un colaborador que no es el creador del proyecto
- **WHEN** abre la vista de detalle del proyecto
- **THEN** el control para agregar integrantes SHALL estar ausente
- **AND** el diálogo SHALL permanecer cerrado

### Requirement: Search and status filters in the project list

The project list SHALL allow a user to search the projects already returned for that user and filter them by active or archived status. Combining search and status filters SHALL narrow only that existing result set and SHALL NOT request or reveal projects outside the user's authorized scope.

#### Scenario: Search and combine project status filters

- **GIVEN** a user has a loaded list of authorized projects
- **WHEN** the user enters a trimmed, case-insensitive query matching a project's title, course code, description, or creator identifier and selects a status filter
- **THEN** the list SHALL show only projects matching both the query and selected status
- **AND** the result count SHALL reflect the filtered list
- **AND** clearing the filters SHALL restore the loaded authorized list

#### Scenario: No project matches the filters

- **GIVEN** a user has a loaded list of authorized projects
- **WHEN** no project matches the active search and status filters
- **THEN** the list SHALL show a no-results state and an action to clear the filters
- **AND** the system SHALL NOT issue a broader project query to fill the empty result
