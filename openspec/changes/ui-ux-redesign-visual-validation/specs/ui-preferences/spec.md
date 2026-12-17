## ADDED Requirements

### Requirement: Persistent color theme preference

The web application SHALL offer system, light, and dark theme modes. The selected mode SHALL persist in the current browser's local storage when available and SHALL NOT require an API or database write. System mode SHALL follow the operating-system color preference.

#### Scenario: Select and persist a theme

- **GIVEN** the application is open in a browser with local storage available
- **WHEN** the user selects light, dark, or system mode
- **THEN** the application SHALL apply that mode
- **AND** SHALL retain the selection after a page reload in the same browser profile

#### Scenario: Follow system preference

- **GIVEN** the user has selected system mode
- **WHEN** the operating-system color preference changes
- **THEN** the application SHALL update its resolved theme without changing the selected mode

#### Scenario: Reading local storage fails

- **GIVEN** the browser's local storage cannot be read
- **WHEN** the application initializes without an explicit default theme
- **THEN** the application SHALL remain usable and initialize in system mode
- **AND** SHALL resolve the theme from the system preference
- **AND** SHALL NOT send the theme preference to the backend

#### Scenario: Writing local storage fails

- **GIVEN** the browser's local storage cannot be written
- **WHEN** the user selects a theme mode
- **THEN** the application SHALL apply and retain that selection in memory for the current session
- **AND** SHALL NOT guarantee that the selection survives a reload
- **AND** SHALL NOT send the theme preference to the backend
