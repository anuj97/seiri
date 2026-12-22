import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ApiErrorResponse } from '@seiri/shared';

const MAX_BODY_BYTES = 10 * 1024 * 1024; // 10 MB (handles large playlist snapshots)

export class HttpError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
  }
}

export function sendJson<T>(
  res: ServerResponse,
  statusCode: number,
  payload: T,
): void {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

export function sendError(
  res: ServerResponse,
  statusCode: number,
  message: string,
): void {
  const payload: ApiErrorResponse = { error: message };
  sendJson(res, statusCode, payload);
}

export function sendRedirect(res: ServerResponse, location: string): void {
  res.writeHead(302, { Location: location });
  res.end();
}

export async function readJsonBody<T = unknown>(
  req: IncomingMessage,
): Promise<T> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new HttpError(413, 'Request body exceeds maximum allowed size.');
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) {
    return {} as T;
  }

  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new HttpError(400, 'Request body is not valid JSON.');
  }
}
