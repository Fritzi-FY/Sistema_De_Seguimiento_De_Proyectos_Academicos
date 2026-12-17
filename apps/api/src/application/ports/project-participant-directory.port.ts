export interface ProjectParticipantDirectory {
  findEligibleByEmail(email: string): Promise<{ userId: string; name: string } | null>;
  findNamesByIds(userIds: string[]): Promise<Map<string, string>>;
}
