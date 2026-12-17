## ADDED Requirements

### Requirement: Non-disruptive session revalidation
The client SHALL perform subsequent session checks in the background while preserving the current interface and SHALL apply only current results, without weakening server-side authorization or absolute expiry.

#### Scenario: Return to an existing session
- **GIVEN** an authenticated user editing a form or viewing a board
- **WHEN** focus or visibility returns and a session check starts
- **THEN** the interface SHALL remain mounted with form, navigation, filters and scroll state preserved
- **AND** concurrent triggers SHALL NOT create unnecessary simultaneous session checks

#### Scenario: Revoked session and stale response
- **GIVEN** session checks or protected requests overlap a login, logout, revocation or expiry
- **WHEN** an obsolete response arrives
- **THEN** it SHALL NOT override a newer session state
- **AND** a current confirmation of revocation or absolute expiry SHALL end protected access

#### Scenario: First check or temporary failure
- **WHEN** the initial session status has not yet been determined
- **THEN** the client MAY show the initial loading screen
- **AND** a later transient verification failure SHALL NOT be misrepresented as a confirmed revocation

### Requirement: Institutional Google link in account settings
The client SHALL display the authorized user's actual Google link status in account settings and offer linking only when appropriate, preserving existing D08 and D09 checks.

#### Scenario: Already linked
- **WHEN** an authenticated account is already linked to Google
- **THEN** account settings SHALL show the linked state without an unnecessary linking action

#### Scenario: Link denied
- **WHEN** an unlinked user attempts a link that fails existing verification or authorization
- **THEN** no identity SHALL be linked or merged and the user SHALL receive a safe message
