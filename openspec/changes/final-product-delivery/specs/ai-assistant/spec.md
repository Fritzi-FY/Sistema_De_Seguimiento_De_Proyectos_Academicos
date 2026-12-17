## ADDED Requirements

### Requirement: Explicit Worker AI configuration and graceful degradation
The Worker SHALL supply the AI adapter with explicit runtime configuration through the existing AIProvider boundary and SHALL preserve controlled behavior when the provider is unavailable.

#### Scenario: Configured provider
- **GIVEN** an authorized request and valid explicit key and model configuration
- **WHEN** the assistant analyzes an authorized project
- **THEN** the adapter SHALL use the injected configuration and transmit only necessary authorized project information
- **AND** enforce configured timeout, limits and response validation

#### Scenario: Missing key or provider failure
- **WHEN** the key is absent, the provider times out, rejects a request or returns an invalid response
- **THEN** the assistant SHALL return a controlled error without exposing secrets
- **AND** project and task operations SHALL remain available
