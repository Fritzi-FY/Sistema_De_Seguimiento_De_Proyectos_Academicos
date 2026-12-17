import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { googleOidcConfig } from './google-oidc.js';

const settings = {
  clientId: 'synthetic-client',
  clientSecret: 'synthetic-secret',
  institutionalDomain: 'unsch.edu.pe',
};

describe('Google institutional claim policy', () => {
  it('uses the exact subject as the account key', () => {
    const provider = googleOidcConfig(settings);
    expect(provider.accountSubject({ profile: { sub: 'subject-123' } })).toBe('subject-123');
    expect(() => provider.accountSubject({ profile: { sub: '' } })).toThrow();
    expect(() => provider.accountSubject({ profile: { sub: null } })).toThrow();
  });
  it('rejects configuration that widens the institutional domain', () => {
    expect(() => googleOidcConfig({ ...settings, institutionalDomain: 'example.test' })).toThrow();
    expect(() =>
      googleOidcConfig({ ...settings, institutionalDomain: 'UNSCH.EDU.PE' }),
    ).not.toThrow();
  });

  it('requires the verified email and hosted domain to match exactly', async () => {
    const provider = googleOidcConfig(settings);
    const key = new TextEncoder().encode('synthetic-only-not-a-real-signing-key');
    const token = async (claims: Record<string, unknown>) =>
      new SignJWT({
        sub: 'synthetic-subject',
        email: 'student@unsch.edu.pe',
        email_verified: true,
        hd: 'unsch.edu.pe',
        ...claims,
      })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuer('https://accounts.google.com')
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(key);

    expect(await provider.getUserInfo({ idToken: await token({}) })).toMatchObject({
      id: 'synthetic-subject',
      emailVerified: true,
    });
    for (const claims of [
      { email_verified: false },
      { email: 'student@other.example' },
      { email: 'student@sub.unsch.edu.pe' },
      { hd: undefined },
      { hd: 'other.example' },
    ])
      expect(await provider.getUserInfo({ idToken: await token(claims) })).toBeNull();
  });
});
