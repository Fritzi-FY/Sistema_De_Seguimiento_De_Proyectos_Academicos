ALTER TABLE public.auth_session
  ADD COLUMN auth_method text CHECK (auth_method IN ('password', 'google'));

ALTER TABLE public.auth_session
  ADD CONSTRAINT auth_session_id_user_unique UNIQUE (id, "userId");

CREATE TABLE public.auth_link_intents (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  session_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES public.auth_user(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose = 'google-link'),
  reauthenticated_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  state_digest text UNIQUE CHECK (state_digest ~ '^[a-f0-9]{64}$'),
  state_bound_at timestamptz,
  state_consumed_at timestamptz,
  linked_at timestamptz,
  FOREIGN KEY (session_id, user_id) REFERENCES public.auth_session(id, "userId") ON DELETE CASCADE,
  CHECK (expires_at > reauthenticated_at AND expires_at <= reauthenticated_at + interval '300 seconds'),
  CHECK ((state_digest IS NULL) = (state_bound_at IS NULL)),
  CHECK (state_bound_at IS NULL OR (state_bound_at >= reauthenticated_at AND state_bound_at < expires_at)),
  CHECK (state_consumed_at IS NULL OR (state_bound_at IS NOT NULL AND state_consumed_at >= state_bound_at AND state_consumed_at < expires_at)),
  CHECK (linked_at IS NULL OR (state_consumed_at IS NOT NULL AND linked_at >= state_consumed_at AND linked_at < expires_at))
);

CREATE INDEX auth_link_intents_session_idx ON public.auth_link_intents(session_id);
