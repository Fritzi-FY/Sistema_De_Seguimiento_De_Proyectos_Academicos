## ADDED Requirements

### Requirement: Traceable gated QA delivery
The delivery pipeline SHALL deploy only approved main revisions to QA after all required checks for that exact revision succeed, preserving a verifiable link between the validated artifact and deployed Worker.

#### Scenario: Approved validated revision
- **GIVEN** all required checks have succeeded for the same approved main SHA
- **WHEN** QA delivery proceeds automatically or by manual dispatch
- **THEN** the pipeline SHALL prevent concurrent or duplicate deployment of that revision
- **AND** deploy the validated artifact, run smoke checks and record full SHA, build digest, Worker version, deployment identifier, time, environment and workflow

#### Scenario: Failed, missing or unrelated check
- **WHEN** any required check fails, is missing or applies to another SHA, or artifact identity cannot be established
- **THEN** the pipeline SHALL NOT deploy and SHALL report the blocking condition

#### Scenario: Production or unapproved ref
- **WHEN** a manual delivery targets production or a revision other than the approved main revision
- **THEN** this QA pipeline SHALL reject the request

### Requirement: Representative controlled QA load evidence
Authenticated load testing SHALL use authorized synthetic accounts and data in QA, with a documented request budget, duration, stop conditions and measured results.

#### Scenario: Staged load
- **WHEN** the test begins
- **THEN** it SHALL start at 2 and 10 virtual users and increase only after quota and metrics permit
- **AND** SHALL record latency mean, p50, p95, p99, throughput, errors, checks, thresholds and recovery
- **AND** SHALL NOT generate load against Google or OpenRouter

#### Scenario: Missing prerequisites or stop condition
- **WHEN** authorization, accounts, zero-additional-cost budget or safe operation cannot be established, or a stop condition is met
- **THEN** the test SHALL NOT proceed and the evidence SHALL state the limitation
