## MODIFIED Requirements

### Requirement: Institutional identity

The system SHALL support Google OAuth for preauthorized accounts only after a security library verifies the ID token signature, issuer, audience and validity, and the backend validates state, nonce and PKCE. The verified email domain and the mandatory hosted-domain claim SHALL both equal `unsch.edu.pe` after domain normalization. The backend SHALL resolve the validated provider, issuer and subject to an internal UUID before establishing an authorized application session. Email, domain, name, hosted domain and external claims SHALL NOT grant roles or permissions.

#### Scenario: Accepted institutional identity

- **GIVEN** an eligible verified Google identity linked to an enabled internal user with an authorized role
- **WHEN** the backend validates the callback and identity claims
- **THEN** it SHALL establish a session for that UUID and apply only the server-authorized role

#### Scenario: Rejected identity domain

- **WHEN** a user authenticates with an email outside the allowed domain
- **THEN** the system SHALL deny institutional access and SHALL NOT create an active institutional session

#### Scenario: Forged or replayed callback

- **WHEN** signature, issuer, audience, validity, state, nonce or required PKCE validation fails
- **THEN** the system SHALL reject the callback without linking an identity or establishing a session

#### Scenario: Hosted-domain and email policy

- **WHEN** the email is unverified, its exact domain is not `unsch.edu.pe`, or `hd` is missing or differs from `unsch.edu.pe` after domain normalization
- **THEN** the system SHALL reject the identity without linking or creating a session

#### Scenario: Unknown or unauthorized account

- **WHEN** a valid institutional identity is not linked to an enabled preauthorized internal user with an active server grant
- **THEN** the system SHALL deny the product session and SHALL NOT create or link an account implicitly

#### Scenario: Internal email is unverified before OAuth updates

- **GIVEN** a previously linked Google identity whose internal user's email is not verified
- **WHEN** a callback provides a verified external email
- **THEN** the system SHALL deny access before any callback-derived update to the user, account or verification attributes
- **AND** it SHALL NOT create a session or treat an automatic verification update as evidence of prior internal verification

#### Scenario: Ambiguous or missing linked identity

- **WHEN** the validated provider, issuer and subject do not resolve to exactly one previously linked identity and existing internal user
- **AND** no valid, unexpired, unrevoked, unconsumed administrative first-activation authorization applies under D09
- **THEN** the system SHALL deny access before any callback-derived identity update or session creation
- **AND** it SHALL NOT create, link, merge or alter an account implicitly

#### Scenario: Disabled or incomplete provider

- **GIVEN** Google federation is disabled by default
- **WHEN** it is not explicitly enabled or is enabled with incomplete required configuration
- **THEN** the system SHALL deny Google authentication without falling back to development authentication or weakening institutional domain policy

#### Scenario: Incorrect callback or return destination

- **WHEN** a callback does not match the authorized callback or a return destination is not an authorized local destination
- **THEN** the system SHALL reject it without redirecting to an external destination or issuing a session

### Requirement: Email credential alternative

The system SHALL support email/password authentication with email verification when a transactional email provider is configured. It SHALL use a mature reviewed credential implementation and SHALL preserve this alternative when federation is enabled. Initial accounts SHALL be preauthorized through an administrative provisioning tool. Only provisioned emails SHALL be eligible, and public registration SHALL be disabled. Roles SHALL be granted by an explicit server administrative authority.

#### Scenario: Unverified email

- **WHEN** a user attempts to use a password account whose email is not verified
- **THEN** the system SHALL prevent protected project access and provide a controlled verification path

#### Scenario: Verified eligible local account

- **GIVEN** a provisioned enabled user satisfying the approved local eligibility policy
- **WHEN** the user submits a valid credential and completes email verification
- **THEN** the system SHALL allow the same session and protected application flow used by federation

#### Scenario: Missing email configuration or invalid verification proof

- **WHEN** real email delivery is unconfigured or verification proof is expired, invalid or already consumed
- **THEN** the system SHALL NOT bypass verification or activate an institutional session
- **AND** a test mail adapter SHALL NOT be enabled implicitly in production

#### Scenario: Password recovery

- **WHEN** a password reset is confirmed with a valid unexpired single-use proof
- **THEN** the system SHALL update the credential through the reviewed library and revoke previous sessions
- **AND** invalid proofs and account lookup responses SHALL NOT disclose account existence

### Requirement: Server-side authorization

The system SHALL validate current session, user status, server-authorized role and resource-level permissions on every protected operation. Client identity claims SHALL NOT replace those checks.

The system SHALL use an existing, unique, valid and active `auth_role_grants` grant as the authoritative representation of the user's active status and administrative preauthorization. It SHALL deny authorization if the grant is absent, inactive, invalid or ambiguous. The server SHALL obtain the role from that grant and SHALL check authorization when creating a session and during its use.

#### Scenario: Missing or invalid administrative grant

- **WHEN** a linked user has no grant or its grant is inactive, invalid or ambiguous
- **THEN** the system SHALL deny authorization before any callback-derived identity update or session creation
- **AND** external claims SHALL NOT supply a role or preauthorization

#### Scenario: Grant revoked after session creation

- **GIVEN** an existing session whose server grant is revoked, becomes inactive, invalid or ambiguous
- **WHEN** the session is used for a subsequent protected operation
- **THEN** the system SHALL deny access without relying on a previously cached role or authorization
- **AND** it SHALL NOT claim to cancel an operation already authorized and in flight

#### Scenario: Unauthorized project access

- **WHEN** a user requests a project without membership or explicit permission
- **THEN** the system SHALL deny the request without disclosing private project data

#### Scenario: Bypass through direct API or development headers

- **GIVEN** session authentication mode
- **WHEN** a request has no valid session but supplies a user UUID, role, development header or Access service token
- **THEN** protected API operations SHALL reject it before product access
- **AND** production SHALL NOT fall back to development authentication

### Requirement: Privilege assignment

The system SHALL prevent users from granting themselves teacher or administrator privileges. Global roles SHALL come from an explicitly authorized server source separate from editable profile and identity-provider claims.

#### Scenario: Self-promotion attempt

- **WHEN** a student submits a request or provider claim attempting to become teacher or administrator
- **THEN** the system SHALL reject the elevation and record a security-relevant event without secrets

#### Scenario: Institutional teacher email without a grant

- **GIVEN** an identity with a verified institutional email and no teacher grant
- **WHEN** the user signs in
- **THEN** the system SHALL NOT infer teacher privilege from email, domain, hosted-domain claim or name
- **AND** teacher assignment to a project SHALL remain a separate authorization relationship

## ADDED Requirements

### Requirement: Single-use OAuth state across instances

The system SHALL bind each validated OAuth state to the exact consumed record and SHALL permit at most one successful flow for that logical state across independent workers and database connections. Invalid, expired or already consumed state and storage failures SHALL NOT authorize a session or account link.

#### Scenario: Successful consumption of a valid state

- **GIVEN** a valid, unexpired and unconsumed OAuth state with an unambiguous persisted record
- **AND** all remaining institutional identity and authorization requirements are satisfied
- **WHEN** the system validates and atomically consumes that exact record
- **THEN** the system SHALL allow the authorized authentication flow to complete successfully
- **AND** the state SHALL NOT be usable again

#### Scenario: Concurrent callbacks

- **GIVEN** two independent instances using independent PostgreSQL connections receive callbacks using the same valid state
- **WHEN** the callbacks race to consume it
- **THEN** at most one SHALL proceed to exchange the authorization code and establish a session
- **AND** the other SHALL fail without a second exchange or session

#### Scenario: Duplicate or mismatched records

- **WHEN** persisted records share an OAuth state identifier or the validated record differs from the consumed record
- **THEN** the system SHALL NOT authorize any affected flow, issue a session, link an identity or exchange an authorization code without confirmed valid consumption
- **AND** the system SHALL NOT repair the inconsistency by automatically deleting or merging records

#### Scenario: Invalid, expired, consumed or unavailable state

- **WHEN** state is absent, invalid, expired, previously consumed or cannot be safely confirmed due to storage failure
- **THEN** the system SHALL reject the flow without issuing a session or linking an identity, including when consumption has an uncertain outcome

### Requirement: Controlled Google entry and secret confinement

The system SHALL expose only explicitly authorized authentication routes and methods, enforce origin and CSRF protections, preserve secure cookies and private no-store responses, and SHALL NOT expose provider tokens, client secrets or credentials to the frontend or diagnostic logs.

#### Scenario: Unapproved native route or cross-origin mutation

- **WHEN** a client calls an unapproved authentication route or submits a cross-origin mutation without valid protection
- **THEN** the system SHALL reject the request without disclosing credentials or issuing a session

### Requirement: Stable internal identity and explicit linking

The system SHALL expose a server-generated internal UUID and map each validated external identity uniquely by provider, issuer and subject. It SHALL NOT merge users solely because emails match or reassign historical actors implicitly.

#### Scenario: Stable subject after email change

- **GIVEN** an external identity already linked to an internal UUID
- **WHEN** a later valid login has the same issuer and subject but changed contact email
- **THEN** the mapping SHALL retain that UUID and SHALL re-evaluate current login eligibility
- **AND** it SHALL NOT silently overwrite a conflicting primary email or transfer another user's data

#### Scenario: Explicit ownership proof and competing links

- **GIVEN** an authenticated internal user who freshly proves both the current credential and new external identity
- **WHEN** linking succeeds
- **THEN** the mapping SHALL commit atomically to that UUID
- **AND** concurrent attempts to bind the same identity to different users SHALL leave at most one binding

#### Scenario: Email collision without proof

- **WHEN** an unknown external identity has an email already associated with a user but no linking proof
- **THEN** the system SHALL NOT merge, grant that user's role or establish that user's session

### Requirement: Recent reauthentication for identity linking

The system SHALL require fresh reauthentication of the current authentication method before initiating identity linking; an existing session alone SHALL NOT satisfy this requirement. For a password-authenticated session it SHALL verify the current password through the existing Better Auth credential mechanism without creating another session or extending the eight-hour absolute session deadline. Password reauthentication SHALL be prioritized for the first institutional link. Cookies, previously issued tokens, email codes and development identities SHALL NOT substitute for reauthentication.

The server SHALL issue a nonrenewable single-use authorization bound to the internal UUID, the currently valid session and explicit linking purpose, and SHALL NOT transfer it between linking attempts, users, sessions or purposes. It SHALL expire when the server clock reaches 300 seconds after successful reauthentication. Single use SHALL hold across independent instances. The new external OAuth attempt SHALL start after reauthentication, last at most 300 seconds and never outlive that authorization. The external proof SHALL be new and retain state, nonce, PKCE and the strict institutional policy.

For a Google-authenticated session, reauthentication SHALL require trustworthy evidence of actual recent authentication with the Google identity already linked to the same UUID. A newly issued ID token alone SHALL NOT establish authentication freshness. Google reauthentication SHALL remain disabled until freshness is demonstrable; real Google use remains disabled while its existing prerequisites are unmet.

The system SHALL apply D07 and require the internal email to have been verified before authorizing linking, and SHALL recheck those conditions within the persistence boundary. Expiration, revocation, mismatch or an uncertain outcome SHALL prevent linking. It SHALL retain attempt limits, CSRF protections, confidentiality and revocation controls.

#### Scenario: Password reauthentication and preserved session

- **GIVEN** a valid password-authenticated session and a D07-authorized user with previously verified internal email
- **WHEN** the current password is verified through Better Auth
- **THEN** the server SHALL permit a new, purpose-bound linking authorization within its validity period
- **AND** it SHALL NOT create another session, extend the absolute session deadline or weaken subsequent password login

#### Scenario: Missing or incorrect reauthentication

- **WHEN** reauthentication is absent or the current password is incorrect
- **THEN** the system SHALL deny linking without issuing a usable authorization or modifying an identity

#### Scenario: Authorization expiration and proof ordering

- **GIVEN** an authorization issued at server time T after successful reauthentication
- **WHEN** it is used before T plus 300 seconds with a valid external attempt initiated after reauthentication and within its own deadline
- **THEN** the system SHALL permit the remaining linking checks to proceed
- **WHEN** server time reaches T plus 300 seconds, or the external proof predates reauthentication or outlives the authorization
- **THEN** the system SHALL reject linking without modifying an identity

#### Scenario: Single use and concurrent attempts

- **GIVEN** a valid linking authorization
- **WHEN** independent instances race to consume it or an already consumed authorization is reused
- **THEN** at most one attempt SHALL consume it and continue
- **AND** all other attempts SHALL fail without linking an identity

#### Scenario: Incorrect authorization binding or revoked access

- **WHEN** the authorization belongs to another UUID, session or purpose, the session is expired or revoked, or the D07 grant is withdrawn during the flow
- **THEN** the system SHALL reject linking and recheck authorization at the persistence boundary
- **AND** a storage failure or uncertain result SHALL NOT authorize linking

#### Scenario: Google token without fresh authentication evidence

- **WHEN** a newly issued Google ID token lacks reliable evidence of fresh authentication for the previously linked identity
- **THEN** the system SHALL reject Google reauthentication and SHALL NOT enable linking through that method

### Requirement: Authoritative session lifecycle

The system SHALL establish, rotate, expire and revoke sessions using a reviewed implementation and persistent server authority. It SHALL enforce an absolute lifetime of at most eight hours, without remember-me or automatic extension of that deadline, and SHALL NOT retain an authoritative role only in a client cookie or global Worker memory.

#### Scenario: User identity and browser reload

- **GIVEN** an enabled user with a valid session
- **WHEN** the browser requests the current-user endpoint or reloads the application
- **THEN** the server SHALL return the internal UUID, minimum permitted profile and current authorized role without exposing credentials

#### Scenario: Expiration or server privilege change

- **WHEN** a session expires, the user is disabled or a server role is revoked
- **THEN** subsequent protected requests SHALL reject the session or revoked privilege without trusting stale client state
- **AND** subsequent requests SHALL NOT extend the absolute deadline

#### Scenario: Confirmed logout and reuse

- **WHEN** logout successfully revokes the session
- **THEN** the browser cookie SHALL expire and subsequent use of the previous session SHALL fail
- **AND** repeated logout SHALL remain safe and idempotent

#### Scenario: Logout transport failure

- **WHEN** revocation cannot be confirmed
- **THEN** the UI SHALL NOT claim confirmed server logout or automatically replay another product mutation
- **AND** no guarantee SHALL be made to cancel already-authorized in-flight writes retroactively

### Requirement: Browser request protection and secret confinement

The system SHALL use secure HttpOnly session cookies, approved SameSite policy, constrained cookie scope and explicit CSRF/origin protection. Private responses SHALL disable shared caching. Credential attempts SHALL have configured limits and controlled errors.

#### Scenario: Cross-origin mutation or replayed verification

- **WHEN** a protected mutation lacks valid CSRF/origin proof or a verification token is replayed
- **THEN** the system SHALL reject it without changing identity, credential, session or project data

#### Scenario: Cookies and browser storage

- **WHEN** a session is established on the supported HTTPS origin
- **THEN** the browser SHALL receive a Secure HttpOnly cookie with the approved SameSite and scope attributes
- **AND** durable session tokens SHALL NOT be stored in localStorage or returned by the current-user endpoint

#### Scenario: Attempt limit and secret-safe diagnostics

- **WHEN** authentication or verification exceeds its configured attempt limit
- **THEN** the server SHALL enforce the limit without enumerating accounts
- **AND** logs SHALL omit passwords, cookies, verification proofs and provider tokens

### Requirement: Frontend session gate

The frontend SHALL determine access through the current-user endpoint and SHALL NOT treat hidden navigation as API authorization.

#### Scenario: Initial request or expired session

- **WHEN** session status is unresolved or the API returns an unauthenticated response
- **THEN** the frontend SHALL withhold protected content, clear stale user-specific state and offer the appropriate login flow
- **AND** a network error SHALL NOT be treated as a valid authenticated session

#### Scenario: Authorized transition and return path

- **WHEN** login succeeds and the server confirms the current user
- **THEN** the frontend SHALL open an allowed local protected route using that UUID and server role
- **AND** arbitrary external return URLs SHALL be rejected

#### Scenario: Primary Google entry, fallback password option, and safe error presentation

- **WHEN** an unauthenticated user views the login gate or returns from a rejected Google OAuth callback
- **THEN** the frontend SHALL present institutional Google sign-in as the primary action while preserving email/password as an alternative
- **AND** it SHALL NOT ask users pending first activation for a temporary password
- **AND** callback rejections SHALL redirect safely to the local access screen displaying a clear generic message without raw technical JSON, internal diagnostic traces, secrets or account enumeration

### Requirement: Administrative first-activation via institutional Google (D09)

The system SHALL support direct first-time activation and session creation via institutional Google for expressly preauthorized internal users who have pending activation and no established credentials, without public registration or automatic email-matching merges.

Activation SHALL require: (a) cryptographic OIDC validation of the Google identity with `email_verified = true`, exact domain `unsch.edu.pe` and mandatory matching `hd` claim; (b) single-use OAuth state and double-barrier exchange confirmation under D01/D06; (c) an explicit, unambiguous, unexpired, unrevoked and unconsumed administrative first-activation authorization bound to the existing internal UUID and expected institutional email; (d) an active, unambiguous `auth_role_grants` server grant under D07; and (e) verified absence of prior `auth_account` bindings for that UUID and absence of any conflicting `google` subject link across all users.

Within a single PostgreSQL transaction boundary (without keeping the transaction open during external OIDC network requests), the system SHALL re-verify all preconditions, promote internal `emailVerified` from `false` to `true` only for that verified activation (DN-01 Option A), insert the federated `(providerId='google', accountId=sub)` identity for the existing UUID, atomically mark the administrative authorization consumed (bounded to at most 30 days under DN-02), and establish an authorized Google session preserving the existing UUID, role, permissions and project history. If the transaction commits the binding but subsequent session creation fails, a subsequent ordinary Google sign-in SHALL authenticate through the linked-identity path without repeating the consumed activation. Accounts with established password credentials SHALL continue using D08 explicit reauthenticated linking and SHALL NOT be claimed through D09.

#### Scenario: First activation of preauthorized student or teacher without password (G01, G02, G11)

- **GIVEN** an existing preauthorized student or teacher user with an active `auth_role_grants` grant, no prior `auth_account` credentials, and a valid unexpired unrevoked unconsumed D09 activation authorization for their `@unsch.edu.pe` email
- **WHEN** the user completes institutional Google authentication with matching verified email, `hd = unsch.edu.pe`, valid state/nonce/PKCE and cryptographically verified ID token
- **THEN** the server SHALL atomically bind `(google, sub)` to the existing internal UUID and consume the D09 authorization
- **AND** it SHALL create an authorized session preserving the original UUID, server-assigned role, permissions and project history

#### Scenario: Subsequent Google login after first activation (G03)

- **GIVEN** a user whose Google identity was bound through D09 first activation
- **WHEN** the user later signs in with the same institutional Google identity
- **THEN** the system SHALL authenticate via the existing D07 linked-identity login path without requiring another activation authorization
- **AND** it SHALL preserve the same UUID and re-evaluate active `auth_role_grants`

#### Scenario: Unpreauthorized institutional user or personal non-institutional account (G04, G05)

- **WHEN** a user authenticates with an `@unsch.edu.pe` account lacking a valid D09 activation authorization and prior link, or with a personal non-institutional account
- **THEN** the system SHALL deny access and SHALL NOT create users, `auth_account` rows, role grants or sessions

#### Scenario: Expired or revoked D09 authorization (G06, G07)

- **GIVEN** a D09 activation authorization that has expired or has been administratively revoked
- **WHEN** the user completes the Google OAuth callback
- **THEN** the persistence boundary SHALL reject activation before creating any `auth_account` row or session

#### Scenario: Concurrent activations or subject already bound to another UUID (G08, G09)

- **GIVEN** concurrent callbacks attempting first activation for the same authorization/subject, or a Google `sub` already linked to another internal UUID
- **WHEN** the activation transactions execute
- **THEN** at most one first activation for an unlinked `(user_id, sub)` SHALL commit, and any conflicting or already-bound subject SHALL be rejected without altering either UUID

#### Scenario: Matching email on account with established password credential (G10, G13)

- **GIVEN** an existing user who already has a `credential` row in `auth_account`
- **WHEN** a Google callback arrives with a matching institutional email without an existing `google` binding
- **THEN** D09 SHALL reject automatic activation and SHALL NOT merge or take over the account
- **AND** the user SHALL retain password login and explicit D08 reauthenticated linking

#### Scenario: Transactional failure without partial effects (G12)

- **WHEN** any error or constraint conflict occurs inside the D09 activation transaction before commit
- **THEN** the transaction SHALL roll back so no `auth_account`, consumed authorization or session is persisted

#### Scenario: Safe error redirect and absence of diagnostic traces in public responses (G14, G15)

- **WHEN** a D09 or Google login callback is rejected, fails, or the user cancels consent at Google (`error=access_denied`)
- **THEN** the system SHALL NOT exchange authorization codes on cancellation or disclose secrets, provider tokens, OAuth state/codes, raw technical JSON or internal diagnostic `trace` payloads to public callers
- **AND** the browser SHALL be redirected safely to the local access route with one of the closed safe error codes (`institutional_access_denied`, `oauth_state_invalid`, `auth_unavailable`, `oauth_cancelled`) rendered as an understandable Spanish message
