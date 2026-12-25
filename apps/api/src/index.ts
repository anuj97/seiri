import { createApiServer } from './app.ts';

const isCloudRun = Boolean(process.env.K_SERVICE);
const host = process.env.HOST ?? (isCloudRun ? '0.0.0.0' : '127.0.0.1');
const parsedPort = Number.parseInt(
  process.env.PORT ?? (isCloudRun ? '8080' : '3001'),
  10,
);
const port = Number.isFinite(parsedPort) ? parsedPort : isCloudRun ? 8080 : 3001;

const server = createApiServer();

server.listen(port, host, () => {
  console.log(`@seiri/api listening on http://${host}:${port}`);
});

function shutdown(): void {
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
