import { createApiServer } from './app.ts';
import { loadDopplerSecrets } from './doppler.ts';

async function main(): Promise<void> {
  const doppler = await loadDopplerSecrets();
  if (doppler.enabled) {
    if (doppler.error) {
      console.error(
        `@seiri/api Doppler secret load failed (${doppler.error}); continuing with existing environment variables.`,
      );
    } else {
      const scope = [doppler.project, doppler.config]
        .filter(Boolean)
        .join('/');
      console.log(
        `@seiri/api loaded ${doppler.loadedCount} secrets from Doppler${scope ? ` (${scope})` : ''}`,
      );
    }
  }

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
}

void main();
