CREATE TABLE public.auth_activation_authorizations (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.auth_user(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose = 'google-first-activation'),
  expected_email text NOT NULL CHECK (
    expected_email = lower(expected_email)
    AND expected_email ~ '^[^[:space:]@]+@unsch\.edu\.pe$'
  ),
  issued_by text NOT NULL CHECK (char_length(trim(issued_by)) > 0),
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revoked_by text,
  consumed_at timestamptz,
  consumed_account_id uuid REFERENCES public.auth_account(id) ON DELETE RESTRICT,
  CHECK (expires_at > issued_at),
  CHECK (expires_at <= issued_at + interval '30 days'),
  CHECK ((revoked_at IS NULL) = (revoked_by IS NULL)),
  CHECK (revoked_by IS NULL OR char_length(trim(revoked_by)) > 0),
  CHECK (revoked_at IS NULL OR revoked_at >= issued_at),
  CHECK (consumed_at IS NULL OR (revoked_at IS NULL AND consumed_at >= issued_at AND consumed_at < expires_at)),
  CHECK ((consumed_at IS NULL) = (consumed_account_id IS NULL))
);

CREATE UNIQUE INDEX auth_activation_authorizations_pending_user_unique
  ON public.auth_activation_authorizations (user_id)
  WHERE consumed_at IS NULL AND revoked_at IS NULL;

CREATE UNIQUE INDEX auth_activation_authorizations_pending_email_unique
  ON public.auth_activation_authorizations (lower(expected_email))
  WHERE consumed_at IS NULL AND revoked_at IS NULL;
