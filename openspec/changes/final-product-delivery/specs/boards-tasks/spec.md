## ADDED Requirements

### Requirement: Academic interface based on authorized data
The academic dashboard and project and board views SHALL prioritize relevant real data and usable task flows without exposing infrastructure diagnostics, internal API messages or visible UUIDs.

#### Scenario: Dashboard and board
- **WHEN** a student or teacher opens the dashboard or an authorized project board
- **THEN** shown counts, progress, deadlines and notifications SHALL be derived only from available authorized data
- **AND** the board SHALL retain task filters, forms, drag and drop and persistence after reload

#### Scenario: Missing data or failure
- **WHEN** academic data is empty, unavailable or fails to load
- **THEN** the interface SHALL show an appropriate empty or safe error state without inventing indicators or revealing internal diagnostics

#### Scenario: Themes and smaller screens
- **WHEN** the user selects light, dark or automatic theme or uses a mobile viewport
- **THEN** the interface SHALL remain usable, responsive and keyboard accessible
