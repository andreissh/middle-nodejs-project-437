import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as Sentry from '@sentry/node';
import {
  captureUnexpectedError,
  initMonitoring,
  sanitizeSentryEvent,
} from '../src/monitoring.js';

describe('monitoring', () => {
  it('stays disabled without a DSN', () => {
    assert.equal(initMonitoring(undefined), false);
    assert.equal(Sentry.isInitialized(), false);
    assert.equal(captureUnexpectedError(new Error('no monitoring')), false);
  });

  it('removes passwords, cookies, query strings and connection strings from events', () => {
    const event = {
      message: 'request failed',
      request: {
        method: 'POST',
        url: '/api/users?token=query-secret-value&debug=true',
        cookies: {
          session_id: 'cookie-secret-value',
        },
        query_string: 'token=query-secret-value',
        data: {
          email: 'user@example.com',
          password: 'body-password-secret-value',
        },
        headers: {
          cookie: 'session_id=cookie-secret-value',
          authorization: 'Bearer authorization-secret-value',
          'content-type': 'application/json',
          'user-agent': 'monitoring-tests',
          'x-forwarded-for': '203.0.113.10',
        },
        env: {
          DATABASE_URL: 'postgresql://user:db-password@db.internal/shop',
        },
      },
      extra: {
        databaseUrl: 'postgresql://user:db-password@db.internal/shop',
        note: 'connection failed: postgresql://user:db-password@db.internal/shop',
        apiToken: 'extra-token-secret-value',
      },
      breadcrumbs: [
        { message: 'body-password-secret-value' },
        { message: 'postgres://user:db-password@db.internal/shop' },
      ],
      sdkProcessingMetadata: {
        normalizedRequest: {
          headers: {
            cookie: 'session_id=cookie-secret-value',
          },
          data: {
            password: 'body-password-secret-value',
          },
        },
      },
    };

    const sanitized = sanitizeSentryEvent(event);
    const serialized = JSON.stringify(sanitized);

    for (const secret of [
      'cookie-secret-value',
      'authorization-secret-value',
      'body-password-secret-value',
      'query-secret-value',
      'db-password',
      'postgresql://',
      'postgres://',
      'extra-token-secret-value',
    ]) {
      assert.equal(serialized.includes(secret), false, `event must not contain ${secret}`);
    }

    assert.equal(sanitized.request.url, '/api/users');
    assert.equal(sanitized.request.cookies, undefined);
    assert.equal(sanitized.request.data, undefined);
    assert.equal(sanitized.request.query_string, undefined);
    assert.equal(sanitized.request.env, undefined);
    assert.deepEqual(sanitized.request.headers, {
      'content-type': 'application/json',
      'user-agent': 'monitoring-tests',
    });
    assert.equal(sanitized.extra.databaseUrl, '[Filtered]');
    assert.equal(sanitized.extra.apiToken, '[Filtered]');
    assert.equal(sanitized.extra.note, 'connection failed: [Filtered]');
    assert.equal(sanitized.sdkProcessingMetadata, undefined);
    assert.equal(sanitized.message, 'request failed');
  });
});
