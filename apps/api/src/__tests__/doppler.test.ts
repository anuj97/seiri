import { describe, expect, it, vi } from 'vitest';
import { loadDopplerSecrets } from '../doppler.ts';
import { loadAppleMusicCredentials } from '../appleMusic/developerToken.ts';

describe('loadDopplerSecrets', () => {
  it('is a no-op when DOPPLER_TOKEN is unset', async () => {
    const fetchFn = vi.fn();
    const env: NodeJS.ProcessEnv = {};

    const result = await loadDopplerSecrets({ env, fetchFn });

    expect(result).toEqual({
      enabled: false,
      loadedCount: 0,
      appliedKeys: [],
    });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('downloads JSON secrets with Bearer auth, protects runtime vars, and preserves explicit overrides', async () => {
    const fetchFn = vi.fn(async () =>
      new Response(
        JSON.stringify({
          DOPPLER_PROJECT: 'seiri',
          DOPPLER_CONFIG: 'prd',
          SPOTIFY_CLIENT_ID: 'sp_id_from_doppler',
          SPOTIFY_CLIENT_SECRET: 'sp_secret_from_doppler',
          GOOGLE_CLIENT_ID: 'yt_id_from_doppler',
          PORT: '9999',
          DOPPLER_TOKEN: 'should_not_overwrite',
          TIDAL_CLIENT_ID: 'td_from_doppler',
          APPLE_TEAM_ID: 'TEAM123456',
          APPLE_KEY_ID: 'KEY1234567',
          APPLE_MUSIC_PRIVATE_KEY_BASE64: Buffer.from(
            '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----',
            'utf8',
          ).toString('base64'),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    ) as unknown as typeof fetch;

    const env: NodeJS.ProcessEnv = {
      DOPPLER_TOKEN: 'dp.st.prd.test_token',
      PORT: '8080',
      TIDAL_CLIENT_ID: 'explicit_override',
      GOOGLE_CLIENT_ID: '   ', // empty/whitespace should be populated
    };

    const result = await loadDopplerSecrets({ env, fetchFn });

    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn).toHaveBeenCalledWith(
      'https://api.doppler.com/v3/configs/config/secrets/download?format=json',
      expect.objectContaining({
        method: 'GET',
        headers: {
          Authorization: 'Bearer dp.st.prd.test_token',
          Accept: 'application/json',
        },
      }),
    );

    expect(result.enabled).toBe(true);
    expect(result.error).toBeUndefined();
    expect(result.project).toBe('seiri');
    expect(result.config).toBe('prd');
    expect(env.SPOTIFY_CLIENT_ID).toBe('sp_id_from_doppler');
    expect(env.SPOTIFY_CLIENT_SECRET).toBe('sp_secret_from_doppler');
    expect(env.GOOGLE_CLIENT_ID).toBe('yt_id_from_doppler');
    expect(env.PORT).toBe('8080');
    expect(env.DOPPLER_TOKEN).toBe('dp.st.prd.test_token');
    expect(env.TIDAL_CLIENT_ID).toBe('explicit_override');

    // Verify Apple Music alias + base64 loading from Doppler-populated env
    const amCreds = loadAppleMusicCredentials(env);
    expect(amCreds).toEqual({
      teamId: 'TEAM123456',
      keyId: 'KEY1234567',
      privateKeyPem:
        '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----',
      origin: undefined,
    });
  });

  it('passes project and config query params when configured', async () => {
    const fetchFn = vi.fn(async () =>
      new Response(JSON.stringify({ SPOTIFY_CLIENT_ID: 'sp_123' }), {
        status: 200,
      }),
    ) as unknown as typeof fetch;

    const env: NodeJS.ProcessEnv = {
      DOPPLER_TOKEN: 'dp.sa.test_token',
      DOPPLER_PROJECT: 'seiri',
      DOPPLER_CONFIG: 'prd',
    };

    await loadDopplerSecrets({ env, fetchFn });

    expect(fetchFn).toHaveBeenCalledWith(
      'https://api.doppler.com/v3/configs/config/secrets/download?format=json&project=seiri&config=prd',
      expect.any(Object),
    );
  });

  it('retries once on transient 5xx responses and fails gracefully on 401', async () => {
    const retryFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('upstream error', { status: 503 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ SPOTIFY_CLIENT_ID: 'recovered' }), {
          status: 200,
        }),
      ) as unknown as typeof fetch;

    const retryEnv: NodeJS.ProcessEnv = { DOPPLER_TOKEN: 'dp.st.prd.retry' };
    const retryRes = await loadDopplerSecrets({ env: retryEnv, fetchFn: retryFetch });
    expect(retryRes.error).toBeUndefined();
    expect(retryEnv.SPOTIFY_CLIENT_ID).toBe('recovered');
    expect(retryFetch).toHaveBeenCalledTimes(2);

    const authFailFetch = vi.fn(async () =>
      new Response('Unauthorized', { status: 401 }),
    ) as unknown as typeof fetch;
    const failEnv: NodeJS.ProcessEnv = { DOPPLER_TOKEN: 'dp.st.prd.bad' };
    const failRes = await loadDopplerSecrets({
      env: failEnv,
      fetchFn: authFailFetch,
    });
    expect(failRes.enabled).toBe(true);
    expect(failRes.loadedCount).toBe(0);
    expect(failRes.error).toContain('HTTP 401');
    expect(authFailFetch).toHaveBeenCalledTimes(1);
  });
});
