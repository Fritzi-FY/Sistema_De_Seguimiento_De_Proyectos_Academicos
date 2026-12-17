## MODIFIED Requirements

### Requirement: Automated tests and quality gates
The repository CI pipeline SHALL enforce strict OpenSpec validation, automated linting, strict TypeScript typechecking, unit/integration test execution, OpenAPI contract verification, dependency and secret scanning, E2E critical-flow verification, and production build verification on pull requests targeting `main`.

#### Scenario: Quality or compilation defects in pull request
- **WHEN** a pull request contains linting errors, TypeScript typecheck failures, failing tests, or build errors
- **THEN** the CI pipeline SHALL fail and block integration into `main`

#### Scenario: Pull request passing all quality gates
- **WHEN** a pull request satisfies strict OpenSpec validation, passes linter checks, compiles without TypeScript errors, passes all automated tests, and successfully executes the build command
- **THEN** the CI pipeline SHALL mark the check suite as successful and allow progression to review

#### Scenario: Security scanning and E2E critical-flow pipeline
- **WHEN** a pull request or dispatch triggers the security/contract and E2E workflows
- **THEN** the pipeline SHALL verify dependency audit thresholds, scan for committed secret patterns, validate the OpenAPI contract, and execute the consolidated Playwright E2E suite against an ephemeral PostgreSQL instance without calling external paid AI or Google OAuth endpoints
- **AND** SHALL publish reproducible verification summaries without exposing credentials

### Requirement: Secure deployment
Production SHALL be deployed over HTTPS from a validated `main` revision and shall not use secrets committed to source control. Continuous delivery pipelines SHALL separate staging and production environments, verify database migrations explicitly, execute post-deployment smoke checks, and document rollback steps.

#### Scenario: Post-deployment check
- **WHEN** a production or staging deployment completes
- **THEN** the pipeline SHALL execute lightweight smoke checks against `GET /api/health` and `GET /api/openapi.json` and record the deployed revision, timestamp, and environment
- **AND** SHALL NOT execute destructive or high-volume load tests against production

### Requirement: Controlled load testing
Load tests SHALL run in isolated local or staging environments with synthetic data and reproducible k6 scripts; production checks SHALL be lightweight.

#### Scenario: Load test
- **WHEN** the load-test suite or workflow runs for a supported profile (`smoke`, `baseline`, `target`, or `spike`)
- **THEN** it SHALL report concurrency (VUs), duration, `p95` latency, error rate (`http_req_failed`), and observed resource or plan limits
- **AND** ordinary read endpoints under the `target` profile (up to 50 VUs) SHALL be evaluated against `p95 <= 500 ms` and error rate `< 1%`
- **AND** SHALL NOT target production, Google OAuth endpoints, or live OpenRouter paid endpoints

#### Scenario: Reject unsafe load test target
- **WHEN** a load-test invocation targets a production hostname or an external identity/AI provider origin
- **THEN** the runner or workflow SHALL abort before generating load traffic

### Requirement: Privacy-safe caching
Private authenticated responses SHALL NOT be cached in shared CDN caches by default, while static immutable frontend assets and public non-sensitive API contract metadata SHALL use explicit selective cache policies.

#### Scenario: Private response
- **WHEN** an authenticated endpoint returns project, board, task, review, notification, activity, or AI summary data
- **THEN** the response SHALL include `no-store` (or `private, no-store`) and `Vary: Cookie` (or equivalent authorization isolation header)
- **AND** SHALL NOT emit `public`, `s-maxage`, or shared CDN cache directives

#### Scenario: Selective CDN caching for immutable assets and public contract
- **WHEN** a client requests versioned static assets under `/assets/*` or the public contract at `GET /api/openapi.json`
- **THEN** versioned `/assets/*` resources SHALL declare immutable long-lived CDN caching (`public, max-age=31536000, immutable`)
- **AND** HTML entrypoints (`/`, `/index.html`) SHALL require revalidation (`no-cache, must-revalidate`) so stale bundles are not pinned
- **AND** `GET /api/openapi.json` SHALL declare an explicit bounded public cache policy (`public, max-age=300, stale-while-revalidate=60`) without including any user or project data

## ADDED Requirements

### Requirement: Consolidated End-to-End critical journey coverage
The system SHALL provide a consolidated, reproducible End-to-End browser test suite covering the core academic workflows against real frontend, API worker, and isolated PostgreSQL persistence without HTTP mocks.

#### Scenario: Critical journeys verified end to end
- **WHEN** the consolidated E2E suite executes against an isolated local or staging stack
- **THEN** it SHALL verify secure session login/logout (`HttpOnly`, `Secure`, `SameSite=Lax`, zero tokens in `localStorage`), horizontal and vertical access isolation, project creation, Kanban board/column/task mutations, paginated task list filters, teacher review request/response, student notification inbox pagination, task activity audit trail, and graceful `503` degradation when the AI provider is unconfigured
- **AND** SHALL emit structured machine-readable results distinguishing local execution from remote staging

#### Scenario: PostgreSQL fixture starts with isolated socket and actionable failure evidence
- **WHEN** the consolidated E2E suite starts its ephemeral PostgreSQL instance in CI
- **THEN** it SHALL place the Unix-domain socket in a writable directory owned by the test process rather than rely on a runner-global socket directory
- **AND** if `pg_ctl` fails to start the instance, it SHALL preserve and report the PostgreSQL server log in the E2E evidence before temporary-file cleanup
- **AND** the failure report SHALL not include credentials or claim a root cause that the PostgreSQL log does not establish

### Requirement: Full-stack scalability readiness
Frontend bundling, backend data access, and PostgreSQL query execution SHALL avoid unbounded payloads, per-item N+1 project lookups, and unindexed hot query paths within free-tier constraints.

#### Scenario: Bounded frontend chunks and batch project lookup
- **WHEN** the frontend production bundle is built and an authorized user lists projects
- **THEN** `vite build` SHALL split stable vendor libraries into separate cacheable chunks
- **AND** project listing SHALL batch-fetch authorized member/assigned projects in a bounded query instead of issuing N+1 per-project lookups

#### Scenario: Measured SQL execution plans without migration collision
- **WHEN** scalability analysis runs against PostgreSQL with synthetic datasets
- **THEN** the project SHALL capture real `EXPLAIN (ANALYZE, BUFFERS)` query metrics for hot paths (projects, paginated tasks, review notifications, and task activity)
- **AND** any proposed new index migration SHALL reserve version numbers after concurrent active identity migrations (`>= 0014`) unless synchronized after their merge

### Requirement: Synchronized architecture diagrams and rubric evidence consolidation
The repository SHALL maintain synchronized high-level and low-level architecture diagrams (source and exported SVG/PNG) and a single evidence traceability matrix mapping evaluation criteria to verified artifacts.

#### Scenario: Reproducible diagrams and rubric traceability
- **WHEN** documentation and evidence consolidation are verified
- **THEN** high-level (C4 Context, C4 Containers, Deployment/CDN topology) and low-level (C4 Components, Sequence diagrams, full ER diagram) Mermaid sources and exported SVG/PNG assets SHALL match the implemented system
- **AND** the rubric evidence matrix SHALL map each criterion to OpenSpec specs, implementation files, reproducible verification commands, observed metrics, and explicit environment boundaries
