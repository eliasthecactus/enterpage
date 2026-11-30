import * as client from 'openid-client';
import type { Env } from '../env.js';
import type { SessionUser } from '../../../shared/schema.js';

/** Thin wrapper around openid-client for Entra ID (works with any OIDC provider). */
export class OidcProvider {
  private config?: Promise<client.Configuration>;

  constructor(private readonly env: Env) {}

  get redirectUri() {
    return `${this.env.PUBLIC_URL}/auth/callback`;
  }

  private configuration() {
    if (!this.config) {
      this.config = client
        .discovery(new URL(this.env.OIDC_ISSUER!), this.env.OIDC_CLIENT_ID!, this.env.OIDC_CLIENT_SECRET!)
        .catch((err) => {
          // Retry discovery on the next login instead of caching the failure forever.
          this.config = undefined;
          throw err;
        });
    }
    return this.config;
  }

  async startLogin() {
    const config = await this.configuration();
    const verifier = client.randomPKCECodeVerifier();
    const state = client.randomState();
    const nonce = client.randomNonce();
    const url = client.buildAuthorizationUrl(config, {
      redirect_uri: this.redirectUri,
      scope: this.env.OIDC_SCOPES,
      response_type: 'code',
      code_challenge: await client.calculatePKCECodeChallenge(verifier),
      code_challenge_method: 'S256',
      state,
      nonce,
    });
    return { url: url.href, verifier, state, nonce };
  }

  async finishLogin(callbackUrl: URL, pending: { verifier: string; state: string; nonce: string }) {
    const config = await this.configuration();
    const tokens = await client.authorizationCodeGrant(config, callbackUrl, {
      pkceCodeVerifier: pending.verifier,
      expectedState: pending.state,
      expectedNonce: pending.nonce,
      idTokenExpected: true,
    });
    const claims = tokens.claims();
    if (!claims) throw new Error('Kein ID-Token erhalten');
    return { user: this.toUser(claims), idToken: tokens.id_token };
  }

  toUser(claims: Record<string, unknown>): SessionUser {
    const str = (v: unknown) => (typeof v === 'string' ? v : '');
    const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
    const roles = list(claims.roles);
    const groups = list(claims.groups);
    const isAdmin =
      roles.includes(this.env.ADMIN_ROLE) || groups.some((g) => this.env.ADMIN_GROUP_IDS.includes(g));
    const email = str(claims.email) || str(claims.preferred_username) || str(claims.upn);
    const name = str(claims.name) || email || 'Unbekannt';
    return {
      id: `sso:${str(claims.tid) || 'tenant'}:${str(claims.oid) || str(claims.sub)}`,
      name,
      firstName: str(claims.given_name) || name.split(/[\s@]/)[0],
      email,
      isAdmin,
      method: 'sso',
    };
  }

  async logoutUrl(idToken?: string) {
    const config = await this.configuration();
    if (!config.serverMetadata().end_session_endpoint) return null;
    const params: Record<string, string> = { post_logout_redirect_uri: `${this.env.PUBLIC_URL}/login?loggedOut=1` };
    if (idToken) params.id_token_hint = idToken;
    return client.buildEndSessionUrl(config, params).href;
  }
}
