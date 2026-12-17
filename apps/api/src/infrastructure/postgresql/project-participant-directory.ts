import type { ProjectParticipantDirectory } from '../../application/ports/project-participant-directory.port.js';
import { currentSqlSession, type SqlSession } from './session.js';

export class PostgresqlProjectParticipantDirectory implements ProjectParticipantDirectory {
  constructor(private readonly session: () => SqlSession = currentSqlSession) {}

  async findEligibleByEmail(email: string): Promise<{ userId: string; name: string } | null> {
    const result = await this.session().query<{ userId: string; name: string }>(
      `SELECT u.id AS "userId", u.name FROM public.auth_user u
       JOIN public.auth_role_grants g ON g.user_id = u.id AND g.active
       WHERE lower(u.email) = $1 AND u."emailVerified" = true`,
      [email],
    );
    return result.rows.length === 1 ? result.rows[0]! : null;
  }

  async findNamesByIds(userIds: string[]): Promise<Map<string, string>> {
    const validIds = userIds.filter((id) =>
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id),
    );
    if (!validIds.length) return new Map();
    const result = await this.session().query<{ userId: string; name: string }>(
      'SELECT id AS "userId", name FROM public.auth_user WHERE id = ANY($1::uuid[])',
      [validIds],
    );
    return new Map(result.rows.map((row) => [row.userId, row.name]));
  }
}
