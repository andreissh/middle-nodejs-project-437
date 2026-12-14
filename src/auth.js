import {
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);

export const SESSION_COOKIE_NAME = 'session_id';
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

const SALT_LENGTH = 16;
const KEY_LENGTH = 64;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(email) {
  return email.trim().toLowerCase();
}

export function parseCredentials(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return null;
  }

  if (typeof body.email !== 'string' || typeof body.password !== 'string') {
    return null;
  }

  const email = normalizeEmail(body.email);

  if (!emailPattern.test(email) || body.password.length < 6) {
    return null;
  }

  return { email, password: body.password };
}

export function toUser(row) {
  return {
    id: String(row.id),
    email: row.email,
  };
}

export async function hashPassword(password) {
  const salt = randomBytes(SALT_LENGTH);
  const derived = await scrypt(password, salt, KEY_LENGTH, SCRYPT_PARAMS);

  return [
    'scrypt',
    SCRYPT_PARAMS.N,
    SCRYPT_PARAMS.r,
    SCRYPT_PARAMS.p,
    salt.toString('base64url'),
    derived.toString('base64url'),
  ].join('$');
}

export async function verifyPassword(password, storedHash) {
  if (typeof storedHash !== 'string') {
    return false;
  }

  const parts = storedHash.split('$');

  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    return false;
  }

  const [, nValue, rValue, pValue, saltValue, hashValue] = parts;
  const N = Number(nValue);
  const r = Number(rValue);
  const p = Number(pValue);

  if (![N, r, p].every(Number.isInteger)) {
    return false;
  }

  try {
    const expected = Buffer.from(hashValue, 'base64url');
    const actual = await scrypt(
      password,
      Buffer.from(saltValue, 'base64url'),
      expected.length,
      { N, r, p },
    );

    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

const hashSessionToken = (token) => createHash('sha256').update(token).digest('hex');

export async function createSession(pool, userId) {
  const token = randomBytes(32).toString('base64url');

  await pool.query(
    `
      INSERT INTO sessions (token_hash, user_id, expires_at)
      VALUES ($1, $2, NOW() + ($3::int * INTERVAL '1 second'))
    `,
    [hashSessionToken(token), userId, SESSION_TTL_SECONDS],
  );

  return token;
}

export async function findUserBySession(pool, token) {
  if (!token) {
    return null;
  }

  const result = await pool.query(
    `
      SELECT u.id, u.email
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > NOW()
    `,
    [hashSessionToken(token)],
  );

  return result.rowCount === 0 ? null : toUser(result.rows[0]);
}

export async function deleteSession(pool, token) {
  if (!token) {
    return;
  }

  await pool.query('DELETE FROM sessions WHERE token_hash = $1', [hashSessionToken(token)]);
}

const sessionCookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/',
};

export function setSessionCookie(reply, token) {
  reply.setCookie(SESSION_COOKIE_NAME, token, {
    ...sessionCookieOptions,
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(reply) {
  reply.clearCookie(SESSION_COOKIE_NAME, sessionCookieOptions);
}
