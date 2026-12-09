import { describe, expect, it } from 'vitest';
import {
  getDefaultRedirectUri,
  getLoopbackOriginUrl,
  isValidSpotifyClientId,
} from '../lib/spotifyConfig';

describe('spotifyConfig', () => {
  it('defaults to an HTTPS 127.0.0.1 callback URL', () => {
    const uri = getDefaultRedirectUri();
    expect(uri).toMatch(/^https:\/\/127\.0\.0\.1:\d+\/callback$/);
  });

  it('builds an HTTPS loopback origin URL', () => {
    const originUrl = getLoopbackOriginUrl();
    expect(originUrl.startsWith('https://127.0.0.1:')).toBe(true);
  });

  it('validates 32-char hexadecimal Spotify Client IDs', () => {
    expect(isValidSpotifyClientId('4a9c8e12b7d0412f9a3e5c6b1f8a2d4e')).toBe(true);
    expect(isValidSpotifyClientId('too-short')).toBe(false);
    expect(isValidSpotifyClientId('zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz')).toBe(false);
  });
});
