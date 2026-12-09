import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { ApiErrorResponse, HealthResponse } from '@seiri/shared';

export interface ApiServerOptions {
  webOrigin?: string;
}

function sendJson<T>(res: ServerResponse, statusCode: number, payload: T): void {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

export function createApiServer(options: ApiServerOptions = {}): http.Server {
  const webOrigin =
    options.webOrigin ?? process.env.WEB_ORIGIN ?? 'https://127.0.0.1:5173';

  return http.createServer((req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('Access-Control-Allow-Origin', webOrigin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const requestUrl = new URL(req.url ?? '/', 'http://127.0.0.1');

    if (req.method === 'GET' && requestUrl.pathname === '/api/health') {
      const health: HealthResponse = {
        status: 'ok',
        service: '@seiri/api',
        timestamp: new Date().toISOString(),
      };
      sendJson(res, 200, health);
      return;
    }

    const notFound: ApiErrorResponse = {
      error: `Route not found: ${req.method ?? 'UNKNOWN'} ${requestUrl.pathname}`,
    };
    sendJson(res, 404, notFound);
  });
}
