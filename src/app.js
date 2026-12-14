import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';

const defaultStaticRoot = fileURLToPath(new URL('../public', import.meta.url));

export default function createApp(pool, options = {}) {
  const { staticRoot = defaultStaticRoot, ...fastifyOptions } = options;
  const app = Fastify(fastifyOptions);

  app.decorate('db', pool);
  app.get('/api/health', async () => ({ status: 'ok' }));

  if (staticRoot && existsSync(staticRoot)) {
    app.register(fastifyStatic, {
      root: staticRoot,
      prefix: '/',
    });
  } else {
    app.log.warn({ staticRoot }, 'Static files directory not found; serving API only');
  }

  return app;
}
