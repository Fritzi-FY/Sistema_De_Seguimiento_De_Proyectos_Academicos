## ADDED Requirements

### Requirement: Dashboard notification session lifecycle

The dashboard SHALL show notification summaries only for the current valid student session. It SHALL NOT request a summary while the session is suspended, SHALL hide prior session data when suspended or signed out, and SHALL discard responses from superseded requests or identities. A restored valid session SHALL load a fresh summary.

#### Scenario: Suspended session and recovery

- **GIVEN** a dashboard with a suspended student session
- **WHEN** the dashboard is mounted or an existing session becomes suspended
- **THEN** it SHALL NOT start a summary request while suspended
- **AND** it SHALL hide previously displayed notifications and discard pending results
- **WHEN** the session becomes valid again
- **THEN** it SHALL request and display a fresh authorized summary

#### Scenario: Logout and late response from another session

- **GIVEN** a student dashboard has displayed notifications or has a pending request
- **WHEN** the user signs out or a different identity starts a session
- **THEN** the prior summary SHALL no longer be visible
- **AND** a late response from the previous session SHALL NOT overwrite the new session's summary

#### Scenario: A stale unauthorized response arrives after a new session

- **GIVEN** session A started a notification summary request and was suspended or replaced by session B
- **WHEN** the old request returns HTTP 401 after session B is active
- **THEN** the old response SHALL NOT invalidate session B or remove its summary

#### Scenario: An unauthorized response belongs to the current session

- **GIVEN** an active student session and its current notification summary request
- **WHEN** that request returns HTTP 401
- **THEN** the application SHALL continue to apply its existing unauthorized-session handling

### Requirement: Role-scoped project dashboard

The project dashboard SHALL present informational summaries derived only from the project data already returned within the user's authorized scope. It SHALL NOT infer additional access or present these summaries as official academic grades or evaluations.

#### Scenario: Student dashboard summaries

- **GIVEN** an authenticated student and the authorized project list has loaded successfully
- **WHEN** the student opens the dashboard
- **THEN** the dashboard SHALL show active project count, active projects expiring within seven days, and expired active project count
- **AND** SHALL show up to the three most recently created projects
- **AND** SHALL derive all counts and projects from the authorized project list

#### Scenario: Teacher or administrator dashboard summaries

- **GIVEN** an authenticated teacher or administrator and the authorized project list has loaded successfully
- **WHEN** the user opens the dashboard
- **THEN** the dashboard SHALL show visible project count, active and archived counts, unique course count, and active projects expiring within seven days
- **AND** SHALL show active projects ordered by target date
- **AND** SHALL derive all counts and projects from the authorized project list

#### Scenario: Project loading fails

- **GIVEN** the authorized project query fails
- **WHEN** the dashboard renders its project summary section
- **THEN** the dashboard SHALL show an error state and retry action instead of presenting stale or success-shaped metrics

### Requirement: Seven-day project deadline metric

The dashboard SHALL count only active projects whose target date is at or after the current instant and no later than seven 24-hour periods after that instant as expiring soon. Archived projects and active projects with target dates before the current instant SHALL NOT be included in this metric.

#### Scenario: Deadline at either boundary

- **GIVEN** an active project with a target date equal to the current instant or exactly seven 24-hour periods later
- **WHEN** dashboard metrics are computed
- **THEN** the project SHALL be counted as expiring soon

#### Scenario: Expired or archived project

- **GIVEN** a project is archived or its active target date is before the current instant
- **WHEN** dashboard metrics are computed
- **THEN** the project SHALL NOT be counted as expiring soon
- **AND** an expired active project SHALL be counted as expired

### Requirement: Refresh dashboard deadline metrics

While the dashboard is visible, it SHALL refresh the time reference used for deadline metrics at least once every 60 seconds. It SHALL also refresh that reference when the page becomes visible again. The seven-day metric SHALL retain its inclusive current-instant and seven-day boundaries.

#### Scenario: Deadline metrics change while visible

- **GIVEN** a visible dashboard with active projects whose target dates are approaching either the current instant or the seven-day boundary
- **WHEN** time advances across either boundary while the dashboard remains visible
- **THEN** within 60 seconds the dashboard SHALL recalculate the metrics using the updated instant
- **AND** a project entering the seven-day window SHALL be counted as expiring soon, and a project whose deadline has passed SHALL be counted as expired instead

#### Scenario: Deadline metrics refresh when visibility returns

- **GIVEN** a dashboard is hidden while time advances across a current-instant or seven-day deadline boundary
- **WHEN** the page becomes visible again
- **THEN** the dashboard SHALL refresh its time reference and recalculate the deadline metrics
- **AND** SHALL apply the inclusive seven-day boundaries to the updated instant
