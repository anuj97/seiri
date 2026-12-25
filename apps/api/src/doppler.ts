export interface LoadDopplerOptions {
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
  apiBaseUrl?: string;
  timeoutMs?: number;
  maxAttempts?: number;
}

export interface LoadDopplerResult {
  enabled: boolean;
  loadedCount: number;
  appliedKeys: string[];
  project?: string;
  config?: string;
  error?: string;
}

const PROTECTED_RUNTIME_KEYS = new Set([
  'DOPPLER_TOKEN',
  'DOPPLER_PROJECT',
  'DOPPLER_CONFIG',
  'DOPPLER_API_URL',
  'PORT',
  'HOST',
  'K_SERVICE',
  'K_REVISION',
  'K_CONFIGURATION',
  'NODE_ENV',
  'GOOGLE_CLOUD_PROJECT',
]);

function buildDopplerDownloadUrl(
  apiBaseUrl: string,
  project?: string,
  config?: string,
): string {
  const base = apiBaseUrl.replace(/\/+$/, '');
  const url = new URL(`${base}/v3/configs/config/secrets/download`);
  url.searchParams.set('format', 'json');
  if (project) url.searchParams.set('project', project);
  if (config) url.searchParams.set('config', config);
  return url.toString();
}

/**
 * Fetches secrets from Doppler at server startup when `DOPPLER_TOKEN` is set
 * and populates unset/empty keys in `process.env`.
 *
 * Designed for Doppler Service Tokens (`dp.st.*`), where project & config are
 * scoped inside the token itself, and also supports Service Account / Personal
 * tokens when `DOPPLER_PROJECT` + `DOPPLER_CONFIG` are provided.
 *
 * Secret values are never logged.
 */
export async function loadDopplerSecrets(
  options: LoadDopplerOptions = {},
): Promise<LoadDopplerResult> {
  const env = options.env ?? process.env;
  const token = (env.DOPPLER_TOKEN ?? '').trim();
  if (!token) {
    return { enabled: false, loadedCount: 0, appliedKeys: [] };
  }

  const project = (env.DOPPLER_PROJECT ?? '').trim() || undefined;
  const config = (env.DOPPLER_CONFIG ?? '').trim() || undefined;
  const apiBaseUrl =
    (options.apiBaseUrl ?? env.DOPPLER_API_URL ?? 'https://api.doppler.com').trim();
  const fetchFn = options.fetchFn ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 8_000;
  const maxAttempts = Math.max(1, options.maxAttempts ?? 2);
  const url = buildDopplerDownloadUrl(apiBaseUrl, project, config);

  let lastError = 'Unknown Doppler error';

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetchFn(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!response.ok) {
        const isRetryable = response.status >= 500 || response.status === 429;
        lastError = `Doppler API returned HTTP ${response.status}`;
        if (isRetryable && attempt < maxAttempts) {
          continue;
        }
        return {
          enabled: true,
          loadedCount: 0,
          appliedKeys: [],
          project,
          config,
          error: lastError,
        };
      }

      const payload = (await response.json()) as unknown;
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return {
          enabled: true,
          loadedCount: 0,
          appliedKeys: [],
          project,
          config,
          error: 'Doppler API returned an unexpected payload shape.',
        };
      }

      const record = payload as Record<string, unknown>;
      const appliedKeys: string[] = [];

      for (const [key, rawVal] of Object.entries(record)) {
        if (typeof rawVal !== 'string') continue;
        if (PROTECTED_RUNTIME_KEYS.has(key)) continue;
        // Respect explicitly provided non-empty runtime overrides
        if (env[key] && env[key]!.trim().length > 0) continue;
        env[key] = rawVal;
        appliedKeys.push(key);
      }

      return {
        enabled: true,
        loadedCount: appliedKeys.length,
        appliedKeys,
        project:
          typeof record.DOPPLER_PROJECT === 'string'
            ? record.DOPPLER_PROJECT
            : project,
        config:
          typeof record.DOPPLER_CONFIG === 'string'
            ? record.DOPPLER_CONFIG
            : config,
      };
    } catch (err) {
      lastError =
        err instanceof Error ? err.message : 'Failed to reach Doppler API';
      if (attempt >= maxAttempts) {
        return {
          enabled: true,
          loadedCount: 0,
          appliedKeys: [],
          project,
          config,
          error: lastError,
        };
      }
    }
  }

  return {
    enabled: true,
    loadedCount: 0,
    appliedKeys: [],
    project,
    config,
    error: lastError,
  };
}
