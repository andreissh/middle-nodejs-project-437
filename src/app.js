import { existsSync } from 'node:fs';
import { STATUS_CODES } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import {
  SESSION_COOKIE_NAME,
  clearSessionCookie,
  createSession,
  deleteSession,
  findUserBySession,
  hashPassword,
  parseCredentials,
  setSessionCookie,
  toUser,
  verifyPassword,
} from './auth.js';
import {
  findProductById,
  listCategories,
  listProducts,
  listPromos,
  parseProductListQuery,
} from './catalog.js';
import {
  createOrder,
  getOrder,
  listOrders,
  parseOrderRequest,
} from './orders.js';
import { captureUnexpectedError } from './monitoring.js';
import {
  addressRequiredProblem,
  createProblem,
  emailTakenProblem,
  invalidCredentialsProblem,
  notFoundProblem,
  unauthorizedProblem,
  unavailableItemsProblem,
  validationProblem,
} from './problems.js';

const defaultStaticRoot = fileURLToPath(new URL('../public', import.meta.url));

export default function createApp(pool, options = {}) {
  const { staticRoot = defaultStaticRoot, ...fastifyOptions } = options;
  const app = Fastify(fastifyOptions);
  const hasStaticRoot = Boolean(staticRoot && existsSync(staticRoot));
  const hasStaticIndex = hasStaticRoot && existsSync(join(staticRoot, 'index.html'));

  app.register(fastifyCookie);
  app.decorate('db', pool);
  app.get('/api/health', async () => ({ status: 'ok' }));
  app.post('/api/__monitoring_test', async () => {
    throw new Error('Temporary monitoring verification error');
  });
  app.post('/api/users', async (request, reply) => {
    const credentials = parseCredentials(request.body);

    if (!credentials) {
      return reply.code(400).send(validationProblem());
    }

    const passwordHash = await hashPassword(credentials.password);
    let user;

    try {
      const result = await pool.query(
        `
          INSERT INTO users (email, password_hash)
          VALUES ($1, $2)
          RETURNING id, email
        `,
        [credentials.email, passwordHash],
      );

      user = result.rows[0];
    } catch (error) {
      if (error.code === '23505' && error.constraint === 'users_email_lower_unique_idx') {
        return reply.code(409).send(emailTakenProblem());
      }

      throw error;
    }

    const token = await createSession(pool, user.id);

    setSessionCookie(reply, token);
    return reply.code(201).send(toUser(user));
  });
  app.post('/api/session', async (request, reply) => {
    const credentials = parseCredentials(request.body);

    if (!credentials) {
      return reply.code(400).send(validationProblem());
    }

    const result = await pool.query(
      'SELECT id, email, password_hash FROM users WHERE lower(email) = $1',
      [credentials.email],
    );

    if (result.rowCount === 0) {
      return reply.code(401).send(invalidCredentialsProblem());
    }

    const user = result.rows[0];
    const passwordMatches = await verifyPassword(credentials.password, user.password_hash);

    if (!passwordMatches) {
      return reply.code(401).send(invalidCredentialsProblem());
    }

    const token = await createSession(pool, user.id);

    setSessionCookie(reply, token);
    return reply.send(toUser(user));
  });
  app.delete('/api/session', async (request, reply) => {
    await deleteSession(pool, request.cookies[SESSION_COOKIE_NAME]);
    clearSessionCookie(reply);
    return reply.code(204).send();
  });
  app.get('/api/me', async (request, reply) => {
    const user = await findUserBySession(pool, request.cookies[SESSION_COOKIE_NAME]);

    if (!user) {
      return reply.code(401).send(unauthorizedProblem());
    }

    return user;
  });
  app.post('/api/orders', async (request, reply) => {
    const user = await findUserBySession(pool, request.cookies[SESSION_COOKIE_NAME]);

    if (!user) {
      return reply.code(401).send(unauthorizedProblem());
    }

    const parsed = parseOrderRequest(request.body);

    if (parsed.error === 'validation-error') {
      return reply.code(400).send(validationProblem());
    }

    if (parsed.error === 'address-required') {
      return reply.code(400).send(addressRequiredProblem());
    }

    const result = await createOrder(pool, user.id, parsed);

    if (result.status === 'unavailable') {
      return reply
        .code(400)
        .send(unavailableItemsProblem(result.unavailableProductIds));
    }

    return reply.code(201).send(result.order);
  });
  app.get('/api/orders', async (request, reply) => {
    const user = await findUserBySession(pool, request.cookies[SESSION_COOKIE_NAME]);

    if (!user) {
      return reply.code(401).send(unauthorizedProblem());
    }

    return listOrders(pool, user.id);
  });
  app.get('/api/orders/:id', async (request, reply) => {
    const user = await findUserBySession(pool, request.cookies[SESSION_COOKIE_NAME]);

    if (!user) {
      return reply.code(401).send(unauthorizedProblem());
    }

    const order = await getOrder(pool, user.id, request.params.id);

    if (!order) {
      return reply.code(404).send(notFoundProblem());
    }

    return order;
  });
  app.get('/api/categories', async () => listCategories(pool));
  app.get('/api/products', async (request, reply) => {
    const query = parseProductListQuery(request.query);

    if (!query) {
      return reply.code(400).send(validationProblem());
    }

    return listProducts(pool, query);
  });
  app.get('/api/products/:id', async (request, reply) => {
    const product = await findProductById(pool, request.params.id);

    if (!product) {
      return reply.code(404).send(notFoundProblem());
    }

    return product;
  });
  app.get('/api/promos', async () => listPromos(pool));

  if (hasStaticRoot) {
    app.register(fastifyStatic, {
      root: staticRoot,
      prefix: '/',
    });
  } else {
    app.log.warn({ staticRoot }, 'Static files directory not found; serving API only');
  }

  app.setErrorHandler((error, request, reply) => {
    const statusCode = error.validation ? 400 : error.statusCode;

    if (typeof statusCode === 'number' && statusCode >= 400 && statusCode < 500) {
      const title = statusCode === 400
        ? 'Validation error'
        : (STATUS_CODES[statusCode] ?? 'Request error');

      return reply.code(statusCode).send(createProblem('validation-error', title, statusCode));
    }

    request.log.error({ err: error }, 'Unhandled error');

    try {
      captureUnexpectedError(error, request);
    } catch (monitoringError) {
      request.log.error({ err: monitoringError }, 'Failed to report error');
    }

    return reply.code(500).send(createProblem('internal-error', 'Internal server error', 500));
  });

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
