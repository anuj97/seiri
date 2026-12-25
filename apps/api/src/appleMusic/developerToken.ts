import crypto from 'node:crypto';
import fs from 'node:fs';

export interface AppleMusicCredentialsConfig {
  teamId: string;
  keyId: string;
  privateKeyPem: string;
  origin?: string;
}

export interface SignedAppleMusicToken {
  developerToken: string;
  expiresAt: string;
  expiresAtEpochSec: number;
}

const DEFAULT_TOKEN_TTL_SECONDS = 3600; // 1 hour (Apple max is 180 days)
const REFRESH_BUFFER_SECONDS = 300; // refresh 5 min before expiry

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64url');
}

export function normalizePemKey(raw: string): string {
  const unquoted = raw.trim().replace(/^["']|["']$/g, '');
  return unquoted.replace(/\\n/g, '\n').trim();
}

export function loadAppleMusicCredentials(
  env: NodeJS.ProcessEnv = process.env,
): AppleMusicCredentialsConfig | null {
  const teamId = (env.APPLE_MUSIC_TEAM_ID ?? env.APPLE_TEAM_ID ?? '').trim();
  const keyId = (env.APPLE_MUSIC_KEY_ID ?? env.APPLE_KEY_ID ?? '').trim();
  let privateKeyPem = (env.APPLE_MUSIC_PRIVATE_KEY ?? '').trim();
  const privateKeyBase64 = (env.APPLE_MUSIC_PRIVATE_KEY_BASE64 ?? '').trim();
  const keyPath = (env.APPLE_MUSIC_PRIVATE_KEY_PATH ?? '').trim();

  if (!privateKeyPem && privateKeyBase64) {
    privateKeyPem = Buffer.from(privateKeyBase64, 'base64').toString('utf8');
  }

  if (!privateKeyPem && keyPath && fs.existsSync(keyPath)) {
    privateKeyPem = fs.readFileSync(keyPath, 'utf8');
  }

  if (!teamId || !keyId || !privateKeyPem) {
    return null;
  }

  const origin = (env.APPLE_MUSIC_ORIGIN ?? '').trim() || undefined;
  return {
    teamId,
    keyId,
    privateKeyPem: normalizePemKey(privateKeyPem),
    origin,
  };
}

/**
 * Signs an Apple Music Developer Token (RFC 7515 ES256 JWT) using Node's
 * built-in WebCrypto/OpenSSL `crypto.sign` with IEEE-P1363 raw (r || s) encoding.
 */
export function signAppleMusicDeveloperToken(
  config: AppleMusicCredentialsConfig,
  nowEpochSec = Math.floor(Date.now() / 1000),
  ttlSeconds = DEFAULT_TOKEN_TTL_SECONDS,
): SignedAppleMusicToken {
  const boundedTtl = Math.max(60, Math.min(ttlSeconds, 15_777_000));
  const exp = nowEpochSec + boundedTtl;

  const header = {
    alg: 'ES256',
    kid: config.keyId,
  };

  const payload: Record<string, unknown> = {
    iss: config.teamId,
    iat: nowEpochSec,
    exp,
  };
  if (config.origin) {
    payload.origin = [config.origin];
  }

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const privateKey = crypto.createPrivateKey(config.privateKeyPem);
  const signature = crypto.sign('sha256', Buffer.from(signingInput, 'utf8'), {
    key: privateKey,
    dsaEncoding: 'ieee-p1363',
  });

  const developerToken = `${signingInput}.${base64UrlEncode(signature)}`;
  return {
    developerToken,
    expiresAt: new Date(exp * 1000).toISOString(),
    expiresAtEpochSec: exp,
  };
}

export class AppleMusicTokenManager {
  private readonly config: AppleMusicCredentialsConfig | null;
  private cached: SignedAppleMusicToken | null = null;

  constructor(config: AppleMusicCredentialsConfig | null = loadAppleMusicCredentials()) {
    this.config = config;
  }

  isConfigured(): boolean {
    return Boolean(this.config);
  }

  getDeveloperToken(): SignedAppleMusicToken | null {
    if (!this.config) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      this.cached &&
      this.cached.expiresAtEpochSec - REFRESH_BUFFER_SECONDS > nowSec
    ) {
      return this.cached;
    }
    this.cached = signAppleMusicDeveloperToken(this.config, nowSec);
    return this.cached;
  }
}
