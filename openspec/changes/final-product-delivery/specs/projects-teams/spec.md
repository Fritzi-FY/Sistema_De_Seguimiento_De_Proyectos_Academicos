## ADDED Requirements

### Requirement: Authorized participant identity and exact email addition
The system SHALL expose readable participant names only in authorized project contexts and SHALL permit the project owner to add an eligible existing participant by exact institutional email while preserving existing membership rules.

#### Scenario: Owner adds existing eligible participant
- **GIVEN** an authenticated owner of project P and an eligible existing user with an exact institutional email
- **WHEN** the owner submits that email for addition as collaborator
- **THEN** the system SHALL enforce existing membership and role constraints and add the corresponding user without exposing a global directory

#### Scenario: Unauthorized, unknown or duplicate target
- **WHEN** a non-owner attempts addition, the exact email cannot identify an eligible user, or the target is already an active member
- **THEN** the operation SHALL be rejected without creating a membership or exposing unrelated personal data

#### Scenario: Authorized member list
- **WHEN** an authorized user views project participants
- **THEN** the system SHALL display available authorized full names and translated roles instead of visible UUIDs
- **AND** email SHALL be displayed only when authorized and available
- **AND** participant identity data SHALL be fetched in batches rather than one query per participant

#### Scenario: Unauthorized identity lookup
- **WHEN** a user requests identities outside an expressly authorized project or roster
- **THEN** the system SHALL NOT disclose names, email addresses or project membership
