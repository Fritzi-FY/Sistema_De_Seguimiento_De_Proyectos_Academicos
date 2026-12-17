-- The index applies only to plaintext OAuth state identifiers. Existing duplicates
-- cause the migration to fail; no verification records are repaired or removed.
CREATE UNIQUE INDEX auth_verification_oauth_state_identifier_unique
  ON public.auth_verification ("identifier")
  WHERE "identifier" LIKE 'auth-state:%';
