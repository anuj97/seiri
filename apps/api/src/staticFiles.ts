import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

export function resolveStaticDir(explicitDir?: string | null): string | null {
  if (explicitDir === null) return null;
  const candidates = [
    explicitDir,
    process.env.STATIC_DIR?.trim(),
    path.resolve(import.meta.dirname, '..', '..', 'web', 'dist'),
    path.resolve(process.cwd(), 'apps', 'web', 'dist'),
  ].filter((v): v is string => Boolean(v));

  for (const dir of candidates) {
    const resolved = path.resolve(dir);
    if (fs.existsSync(path.join(resolved, 'index.html'))) {
      return resolved;
    }
  }
  return null;
}

export function tryServeStatic(
  staticDir: string,
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
): boolean {
  const method = (req.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return false;

  let decodedPath = '/';
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    return false;
  }

  const relativePath = decodedPath.replace(/^\/+/, '');
  const candidate = path.resolve(staticDir, relativePath || 'index.html');
  const rootPrefix = staticDir.endsWith(path.sep)
    ? staticDir
    : `${staticDir}${path.sep}`;

  let fileToServe: string | null = null;
  if (
    (candidate === staticDir || candidate.startsWith(rootPrefix)) &&
    fs.existsSync(candidate) &&
    fs.statSync(candidate).isFile()
  ) {
    fileToServe = candidate;
  } else if (!path.extname(relativePath)) {
    // SPA client-side route fallback (e.g., /callback, /callback/tidal)
    const indexPath = path.join(staticDir, 'index.html');
    if (fs.existsSync(indexPath)) {
      fileToServe = indexPath;
    }
  }

  if (!fileToServe) return false;

  const ext = path.extname(fileToServe).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  const isHashedAsset =
    fileToServe.includes(`${path.sep}assets${path.sep}`) && ext !== '.html';
  const cacheControl = isHashedAsset
    ? 'public, max-age=31536000, immutable'
    : 'no-cache';

  const body = fs.readFileSync(fileToServe);
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': body.byteLength,
    'Cache-Control': cacheControl,
  });
  if (method === 'HEAD') {
    res.end();
  } else {
    res.end(body);
  }
  return true;
}
