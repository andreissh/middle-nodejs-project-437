import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { listCategories } from './catalog.js';
import { notFoundProblem, unauthorizedProblem } from './problems.js';
import { findProductById, productPage, promos } from './stubs.js';

const defaultStaticRoot = fileURLToPath(new URL('../public', import.meta.url));

export default function createApp(pool, options = {}) {
  const { staticRoot = defaultStaticRoot, ...fastifyOptions } = options;
  const app = Fastify(fastifyOptions);
  const hasStaticRoot = Boolean(staticRoot && existsSync(staticRoot));
  const hasStaticIndex = hasStaticRoot && existsSync(join(staticRoot, 'index.html'));

  app.decorate('db', pool);
  app.get('/api/health', async () => ({ status: 'ok' }));
  app.get('/api/categories', async () => listCategories(pool));
  app.get('/api/products', async () => productPage);
  app.get('/api/products/:id', async (request, reply) => {
    const product = findProductById(request.params.id);

    if (!product) {
      return reply.code(404).send(notFoundProblem());
    }

    return product;
  });
  app.get('/api/promos', async () => promos);
  app.get('/api/me', async (request, reply) => reply.code(401).send(unauthorizedProblem()));

  if (hasStaticRoot) {
    app.register(fastifyStatic, {
      root: staticRoot,
      prefix: '/',
    });
  } else {
    app.log.warn({ staticRoot }, 'Static files directory not found; serving API only');
  }

  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/api/')) {
      return reply.code(404).send(notFoundProblem());
    }

    if (hasStaticIndex) {
      return reply.sendFile('index.html');
    }

    return reply.code(404).send(notFoundProblem());
  });

  return app;
}
