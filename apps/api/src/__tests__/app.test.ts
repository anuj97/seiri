import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import type { ApiErrorResponse, HealthResponse } from '@seiri/shared';
import { createApiServer } from '../app.ts';

let activeServer: ReturnType<typeof createApiServer> | null = null;

async function startTestServer(webOrigin = 'https://127.0.0.1:5173'): Promise<string> {
  const server = createApiServer({ webOrigin });
  activeServer = server;

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
}

afterEach(async () => {
  if (!activeServer) return;
  const server = activeServer;
  activeServer = null;
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

describe('@seiri/api server', () => {
  it('returns health status on GET /api/health', async () => {
    const baseUrl = await startTestServer();
    const response = await fetch(`${baseUrl}/api/health`);

    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe(
      'https://127.0.0.1:5173',
    );

    const payload = (await response.json()) as HealthResponse;
    expect(payload.status).toBe('ok');
    expect(payload.service).toBe('@seiri/api');
    expect(Number.isNaN(Date.parse(payload.timestamp))).toBe(false);
  });

  it('returns 404 JSON for unknown routes', async () => {
    const baseUrl = await startTestServer();
    const response = await fetch(`${baseUrl}/api/does-not-exist`);

    expect(response.status).toBe(404);
    const payload = (await response.json()) as ApiErrorResponse;
    expect(payload.error).toContain('/api/does-not-exist');
  });
});
