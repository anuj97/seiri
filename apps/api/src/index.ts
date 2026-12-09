import { createApiServer } from './app.ts';

const host = process.env.HOST ?? '127.0.0.1';
const parsedPort = Number.parseInt(process.env.PORT ?? '3001', 10);
const port = Number.isFinite(parsedPort) ? parsedPort : 3001;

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
