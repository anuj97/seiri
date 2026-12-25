/**
 * Lazy-loaded official Apple MusicKit JS v3 browser client.
 * Loads https://js-cdn.music.apple.com/musickit/v3/musickit.js on demand so
 * users who do not connect Apple Music pay zero script overhead.
 */

const MUSICKIT_CDN_URL = 'https://js-cdn.music.apple.com/musickit/v3/musickit.js';

export interface MusicKitInstance {
  developerToken: string;
  musicUserToken: string;
  storefrontId?: string;
  isAuthorized: boolean;
  authorize(): Promise<string | undefined>;
  unauthorize(): Promise<void>;
}

interface MusicKitGlobal {
  configure(config: {
    developerToken: string;
    app: { name: string; build: string };
  }): Promise<MusicKitInstance> | MusicKitInstance;
  getInstance(): MusicKitInstance;
}

declare global {
  interface Window {
    MusicKit?: MusicKitGlobal;
  }
}

export interface AppleMusicSession {
  developerToken: string;
  musicUserToken: string;
  storefront: string;
}

let scriptLoadPromise: Promise<MusicKitGlobal> | null = null;
let configuredInstance: MusicKitInstance | null = null;
let configuredDevToken: string | null = null;

export function loadMusicKitScript(): Promise<MusicKitGlobal> {
  if (typeof window === 'undefined') {
    return Promise.reject(
      new Error('Apple Music requires a browser environment.'),
    );
  }
  if (window.MusicKit) {
    return Promise.resolve(window.MusicKit);
  }
  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }

  scriptLoadPromise = new Promise<MusicKitGlobal>((resolve, reject) => {
    const onLoaded = () => {
      document.removeEventListener('musickitloaded', onLoaded);
      if (window.MusicKit) {
        resolve(window.MusicKit);
      } else {
        scriptLoadPromise = null;
        reject(new Error('MusicKit JS loaded without initializing MusicKit.'));
      }
    };

    document.addEventListener('musickitloaded', onLoaded);

    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${MUSICKIT_CDN_URL}"]`,
    );
    if (existing) {
      if (window.MusicKit) {
        onLoaded();
      }
      return;
    }

    const script = document.createElement('script');
    script.src = MUSICKIT_CDN_URL;
    script.async = true;
    script.onerror = () => {
      document.removeEventListener('musickitloaded', onLoaded);
      scriptLoadPromise = null;
      reject(new Error('Could not load Apple MusicKit JS from Apple CDN.'));
    };
    document.head.appendChild(script);
  });

  return scriptLoadPromise;
}

async function ensureConfiguredInstance(
  developerToken: string,
): Promise<MusicKitInstance> {
  const MusicKit = await loadMusicKitScript();
  if (configuredInstance && configuredDevToken === developerToken) {
    return configuredInstance;
  }
  const instance = await MusicKit.configure({
    developerToken,
    app: {
      name: 'Seiri',
      build: '1.0.0',
    },
  });
  configuredInstance = instance;
  configuredDevToken = developerToken;
  return instance;
}

export async function authorizeAppleMusic(
  developerToken: string,
): Promise<AppleMusicSession> {
  const instance = await ensureConfiguredInstance(developerToken);
  const musicUserToken = await instance.authorize();
  if (!musicUserToken) {
    throw new Error('Apple Music authorization was cancelled or declined.');
  }
  return {
    developerToken,
    musicUserToken,
    storefront: (instance.storefrontId || 'us').trim().toLowerCase(),
  };
}

export async function getCachedAppleMusicSession(
  developerToken: string,
): Promise<AppleMusicSession | null> {
  try {
    const instance = await ensureConfiguredInstance(developerToken);
    if (!instance.isAuthorized || !instance.musicUserToken) {
      return null;
    }
    return {
      developerToken,
      musicUserToken: instance.musicUserToken,
      storefront: (instance.storefrontId || 'us').trim().toLowerCase(),
    };
  } catch {
    return null;
  }
}

export async function signOutAppleMusic(): Promise<void> {
  if (!configuredInstance) return;
  try {
    await configuredInstance.unauthorize();
  } catch {
    // ignore unauthorize failures
  }
}
