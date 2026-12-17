type VerificationAdapter = {
  deleteVerificationByIdentifier(identifier: string): Promise<void>;
  consumeVerificationValue(identifier: string): Promise<unknown | null>;
};

/** Ensure Better Auth's database-backed OAuth state can be consumed only once. */
export function guardOAuthStateConsumption(adapter: VerificationAdapter): void {
  const deleteVerification = adapter.deleteVerificationByIdentifier.bind(adapter);
  adapter.deleteVerificationByIdentifier = async (identifier) => {
    if (!identifier.startsWith('auth-state:')) {
      await deleteVerification(identifier);
      return;
    }
    const consumed = await adapter.consumeVerificationValue(identifier);
    if (!consumed) throw new Error('OAuth state is invalid or already consumed');
  };
}
