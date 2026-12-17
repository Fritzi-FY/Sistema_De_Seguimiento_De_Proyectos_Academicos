import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { TLSSocket } from 'node:tls';
import { Client } from 'pg';
import {
  prepareConnection,
  verifyExternalTls,
  type RemoteProfile,
} from '../migrations/remote-profile.ts';
import {
  issueGoogleFirstActivationAuthorization,
  provisionGoogleFirstActivationUser,
  revokeGoogleFirstActivationAuthorization,
} from '../src/infrastructure/auth/google-activation-admin.ts';

function parseArgs(argv: string[]): { command: string; flags: Record<string, string> } {
  const [command = '', ...rest] = argv;
  const flags: Record<string, string> = {};
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i] ?? '';
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq !== -1) {
      flags[arg.slice(2, eq)] = arg.slice(eq + 1);
    } else {
      const next = rest[i + 1];
      if (next && !next.startsWith('--')) {
        flags[arg.slice(2)] = next;
        i++;
      } else {
        flags[arg.slice(2)] = 'true';
      }
    }
  }
  return { command, flags };
}

async function openAdminClient(): Promise<Client> {
  const remoteProfile = process.env.IS488_MIGRATION_REMOTE_PROFILE
    ? (JSON.parse(
        readFileSync(process.env.IS488_MIGRATION_REMOTE_PROFILE, 'utf8'),
      ) as RemoteProfile)
    : undefined;
  const baseConnection = {
    host: process.env.IS488_MIGRATION_HOST,
    port: Number(process.env.IS488_MIGRATION_PORT),
    database: process.env.IS488_MIGRATION_DATABASE,
    user: process.env.IS488_MIGRATION_USER,
    password: process.env.IS488_MIGRATION_PASSWORD,
    connectionTimeoutMillis: 5000,
    options: '-c statement_timeout=10000 -c lock_timeout=5000',
  };
  const runtimeRole = process.env.IS488_RUNTIME_ROLE ?? '';
  const prepared = prepareConnection(baseConnection, runtimeRole, remoteProfile);
  const client = new Client(prepared);
  await client.connect();
  if (remoteProfile) {
    const stream = (client as unknown as { connection?: { stream?: TLSSocket } }).connection
      ?.stream;
    if (!stream) {
      await client.end().catch(() => {});
      throw new Error('Remote TLS socket unavailable');
    }
    verifyExternalTls(stream, remoteProfile.host);
  }
  return client;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { command, flags } = parseArgs(process.argv.slice(2));
  if (!['provision', 'issue', 'revoke'].includes(command)) {
    console.error(
      'Usage: google-activation-admin.ts <provision|issue|revoke> [--email ...] [--name ...] [--role student|teacher|admin] [--ttl-days 7] [--issued-by ...] [--auth-id ...] [--revoked-by ...]',
    );
    process.exit(1);
  }
  const client = await openAdminClient();
  try {
    const ttlDays = flags['ttl-days'] ? Number(flags['ttl-days']) : undefined;
    if (command === 'provision') {
      const result = await provisionGoogleFirstActivationUser(client, {
        email: flags.email ?? '',
        name: flags.name ?? '',
        role: (flags.role ?? 'student') as 'student' | 'teacher' | 'admin',
        issuedBy: flags['issued-by'] ?? 'explicit-administrative-operator',
        ttlDays,
      });
      console.log(
        JSON.stringify({
          action: 'provision',
          userId: result.userId,
          authorizationId: result.authorizationId,
          role: result.role,
          expiresAt: result.expiresAt,
        }),
      );
    } else if (command === 'issue') {
      const result = await issueGoogleFirstActivationAuthorization(client, {
        email: flags.email ?? '',
        issuedBy: flags['issued-by'] ?? 'explicit-administrative-operator',
        ttlDays,
      });
      console.log(
        JSON.stringify({
          action: 'issue',
          userId: result.userId,
          authorizationId: result.authorizationId,
          expiresAt: result.expiresAt,
        }),
      );
    } else if (command === 'revoke') {
      const result = await revokeGoogleFirstActivationAuthorization(client, {
        authorizationId: flags['auth-id'],
        email: flags.email,
        revokedBy: flags['revoked-by'] ?? 'explicit-administrative-operator',
      });
      console.log(JSON.stringify({ action: 'revoke', ...result }));
    }
  } finally {
    await client.end().catch(() => {});
  }
}
