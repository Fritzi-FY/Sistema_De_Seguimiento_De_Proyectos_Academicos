import { decodeJwt } from 'jose';
import type { OAuthDiagnostics } from './oauth-diagnostics.js';

const GOOGLE_ISSUER = 'https://accounts.google.com';

/** Configuration for Better Auth's generic OIDC provider; it is not enabled by itself. */
export function googleOidcConfig(settings: {
  clientId: string;
  clientSecret: string;
  institutionalDomain: string;
  diag?: OAuthDiagnostics;
}) {
  if (settings.institutionalDomain.toLowerCase() !== 'unsch.edu.pe') {
    throw new Error('Institutional domain configuration rejected');
  }
  return {
    providerId: 'google',
    accountSubject({ profile }: { profile: { sub?: unknown } }) {
      if (typeof profile.sub !== 'string' || !profile.sub.trim())
        throw new Error('Invalid Google subject');
      return profile.sub;
    },
    clientId: settings.clientId,
    clientSecret: settings.clientSecret,
    discoveryUrl: `${GOOGLE_ISSUER}/.well-known/openid-configuration`,
    scopes: ['openid', 'email', 'profile'],
    pkce: true,
    requireIdTokenVerification: true,
    disableImplicitSignUp: true,
    disableSignUp: true,
    requireEmailVerification: true,
    async getUserInfo({ idToken }: { idToken?: string }) {
      // The generic OIDC provider verifies signature, audience, expiry and nonce first.
      if (!idToken) {
        settings.diag?.emit('OIDC_VALIDATION', 'rejected', { reason: 'missing_id_token' });
        return null;
      }
      try {
        const claims = decodeJwt(idToken);
        const domain = settings.institutionalDomain.toLowerCase();
        const email = typeof claims.email === 'string' ? claims.email : '';
        const parts = email.split('@');
        const issOk = claims.iss === GOOGLE_ISSUER;
        const subOk = typeof claims.sub === 'string' && Boolean(claims.sub.trim());
        const timestampsOk = typeof claims.iat === 'number' && typeof claims.exp === 'number';
        const emailVerifiedOk = claims.email_verified === true;
        const hdOk = typeof claims.hd === 'string' && claims.hd.toLowerCase() === domain;
        const emailDomainOk =
          parts.length === 2 &&
          Boolean(parts[0]) &&
          Boolean(domain) &&
          parts[1]?.toLowerCase() === domain;
        if (!issOk || !subOk || !timestampsOk || !emailVerifiedOk || !hdOk || !emailDomainOk) {
          settings.diag?.emit('OIDC_VALIDATION', 'rejected', {
            reason: 'claim_policy_rejected',
            issOk,
            subOk,
            timestampsOk,
            emailVerifiedOk,
            hdOk,
            emailDomainOk,
          });
          return null;
        }
        settings.diag?.emit('OIDC_VALIDATION', 'ok', { claimPolicyOk: true });
        return {
          iss: GOOGLE_ISSUER,
          sub: claims.sub as string,
          id: claims.sub as string,
          email,
          emailVerified: true,
          name: typeof claims.name === 'string' ? claims.name : email,
          image: typeof claims.picture === 'string' ? claims.picture : undefined,
        };
      } catch (error) {
        settings.diag?.emit('OIDC_VALIDATION', 'error', {
          reason: 'decode_failed',
          errorName: error instanceof Error ? error.name : typeof error,
        });
        return null;
      }
    },
  };
}
