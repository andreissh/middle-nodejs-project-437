import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import createApp from '../src/app.js';
import { SESSION_COOKIE_NAME, SESSION_TTL_SECONDS } from '../src/auth.js';
import { createPool } from '../src/db.js';

const staticRoot = fileURLToPath(new URL('../test-fixtures/static', import.meta.url));
const testDatabaseUrl = process.env.TEST_DATABASE_URL;

assert.ok(testDatabaseUrl, 'TEST_DATABASE_URL must be set for the test suite');

const pool = createPool(testDatabaseUrl);
const app = createApp(pool, { logger: false, staticRoot });

after(async () => {
  await app.close();
  await pool.end();
});

const uniqueEmail = (prefix) => `${prefix}-${randomUUID()}@example.com`;

const setCookies = (response) => {
  const value = response.headers['set-cookie'];

  if (!value) {
    return [];
  }

  return Array.isArray(value) ? value : [value];
};

const getSessionCookie = (response) => {
  const cookie = setCookies(response)
    .find((line) => line.startsWith(`${SESSION_COOKIE_NAME}=`));

  return cookie ? cookie.split(';')[0] : null;
};

const register = (payload) => app.inject({
  method: 'POST',
  url: '/api/users',
  payload,
});

const login = (payload) => app.inject({
  method: 'POST',
  url: '/api/session',
  payload,
});

const getMe = (cookie) => app.inject({
  method: 'GET',
  url: '/api/me',
  headers: cookie ? { cookie } : {},
});

describe('authentication API', () => {
  it('registers a user, normalizes email, and opens a session', async () => {
    const email = uniqueEmail('register');
    const password = 'secret1';

    const response = await register({
      email: `  ${email.toUpperCase()}  `,
      password,
    });

    assert.equal(response.statusCode, 201);

    const user = response.json();

    assert.deepEqual(Object.keys(user).sort(), ['email', 'id']);
    assert.match(user.id, /^\d+$/);
    assert.equal(user.email, email);

    const cookies = setCookies(response);
    const sessionCookie = getSessionCookie(response);

    assert.ok(sessionCookie);
    assert.match(cookies[0], /;\s*HttpOnly/i);
    assert.match(cookies[0], /;\s*Secure/i);
    assert.match(cookies[0], /;\s*SameSite=Lax/i);
    assert.match(cookies[0], /;\s*Path=\//i);
    assert.match(cookies[0], new RegExp(`;\\s*Max-Age=${SESSION_TTL_SECONDS}`, 'i'));

    const meResponse = await getMe(sessionCookie);

    assert.equal(meResponse.statusCode, 200);
    assert.deepEqual(meResponse.json(), user);

    const storedUser = await pool.query(
      'SELECT email, password_hash FROM users WHERE id = $1',
      [user.id],
    );

    assert.equal(storedUser.rows[0].email, email);
    assert.notEqual(storedUser.rows[0].password_hash, password);
    assert.match(storedUser.rows[0].password_hash, /^scrypt\$/);
  });

  it('rejects registration with an email that is already taken', async () => {
    const email = uniqueEmail('duplicate');
    const first = await register({ email, password: 'secret1' });

    assert.equal(first.statusCode, 201);

    const second = await register({
      email: ` ${email.toUpperCase()} `,
      password: 'secret1',
    });

    assert.equal(second.statusCode, 409);
    assert.match(second.headers['content-type'], /^application\/json/);
    assert.deepEqual(second.json(), {
      type: '/problems/email-taken',
      title: 'Email already taken',
      status: 409,
    });

    const users = await pool.query(
      'SELECT COUNT(*)::int AS count FROM users WHERE lower(email) = $1',
      [email],
    );

    assert.equal(users.rows[0].count, 1);
  });

  it('returns validation-error for malformed registration bodies', async () => {
    const invalidBodies = [
      {},
      { email: 'not-an-email', password: 'secret1' },
      { email: 'valid@example.com', password: '12345' },
      { email: 'valid@example.com' },
      { email: 42, password: 'secret1' },
    ];

    for (const payload of invalidBodies) {
      const response = await register(payload);
      const body = response.json();

      assert.equal(response.statusCode, 400);
      assert.match(response.headers['content-type'], /^application\/json/);
      assert.equal(body.type, '/problems/validation-error');
      assert.equal(body.status, 400);
      assert.equal(typeof body.title, 'string');
    }
  });

  it('logs in with normalized email and returns the current user', async () => {
    const email = uniqueEmail('login');
    const password = 'secret1';
    const registration = await register({ email, password });
    const user = registration.json();

    const response = await login({
      email: ` ${email.toUpperCase()} `,
      password,
    });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), user);

    const sessionCookie = getSessionCookie(response);

    assert.ok(sessionCookie);

    const meResponse = await getMe(sessionCookie);

    assert.equal(meResponse.statusCode, 200);
    assert.deepEqual(meResponse.json(), user);
  });

  it('returns the same 401 for an unknown email and a wrong password', async () => {
    const email = uniqueEmail('invalid-login');
    await register({ email, password: 'secret1' });

    const wrongPassword = await login({ email, password: 'wrong-password' });
    const unknownEmail = await login({
      email: uniqueEmail('unknown'),
      password: 'wrong-password',
    });

    for (const response of [wrongPassword, unknownEmail]) {
      assert.equal(response.statusCode, 401);
      assert.match(response.headers['content-type'], /^application\/json/);
      assert.deepEqual(response.json(), {
        type: '/problems/invalid-credentials',
        title: 'Invalid credentials',
        status: 401,
      });
    }

    const invalidBody = await login({ email, password: '123' });

    assert.equal(invalidBody.statusCode, 400);
    assert.equal(invalidBody.json().type, '/problems/validation-error');
  });

  it('returns 401 for /api/me without a valid session', async () => {
    const anonymous = await getMe();
    const invalidCookie = await getMe(`${SESSION_COOKIE_NAME}=not-a-real-session`);

    for (const response of [anonymous, invalidCookie]) {
      assert.equal(response.statusCode, 401);
      assert.deepEqual(response.json(), {
        type: '/problems/unauthorized',
        title: 'Unauthorized',
        status: 401,
      });
    }
  });

  it('deletes the session on logout, so the old cookie no longer works', async () => {
    const email = uniqueEmail('logout');
    const registration = await register({ email, password: 'secret1' });
    const user = registration.json();
    const cookie = getSessionCookie(registration);

    const logout = await app.inject({
      method: 'DELETE',
      url: '/api/session',
      headers: { cookie },
    });

    assert.equal(logout.statusCode, 204);
    assert.equal(logout.body, '');
    assert.ok(
      setCookies(logout).some((line) => line.startsWith(`${SESSION_COOKIE_NAME}=`)),
    );

    const sessions = await pool.query(
      'SELECT COUNT(*)::int AS count FROM sessions WHERE user_id = $1',
      [user.id],
    );

    assert.equal(sessions.rows[0].count, 0);

    const meResponse = await getMe(cookie);

    assert.equal(meResponse.statusCode, 401);
    assert.equal(meResponse.json().type, '/problems/unauthorized');
  });

  it('treats an expired session as closed', async () => {
    const email = uniqueEmail('expired');
    const registration = await register({ email, password: 'secret1' });
    const user = registration.json();
    const cookie = getSessionCookie(registration);

    await pool.query(
      "UPDATE sessions SET expires_at = NOW() - INTERVAL '1 second' WHERE user_id = $1",
      [user.id],
    );

    const meResponse = await getMe(cookie);

    assert.equal(meResponse.statusCode, 401);
    assert.equal(meResponse.json().type, '/problems/unauthorized');
  });

  it('returns 409 instead of 500 when two registrations race for one email', async () => {
    const email = uniqueEmail('race');

    const responses = await Promise.all([
      register({ email, password: 'secret1' }),
      register({ email, password: 'secret1' }),
    ]);
    const statuses = responses.map((response) => response.statusCode).sort((a, b) => a - b);

    assert.deepEqual(statuses, [201, 409]);

    const conflict = responses.find((response) => response.statusCode === 409);

    assert.equal(conflict.json().type, '/problems/email-taken');

    const users = await pool.query(
      'SELECT COUNT(*)::int AS count FROM users WHERE lower(email) = $1',
      [email],
    );

    assert.equal(users.rows[0].count, 1);
  });
});
