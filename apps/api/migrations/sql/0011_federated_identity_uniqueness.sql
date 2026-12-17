-- Credential accounts retain their existing behavior. Any duplicate federated
-- identity makes index creation fail without altering or merging existing rows.
CREATE UNIQUE INDEX auth_account_federated_identity_unique
  ON public.auth_account ("providerId", "accountId")
  WHERE "providerId" <> 'credential';
