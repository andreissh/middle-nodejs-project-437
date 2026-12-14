import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_PORT, getConfig } from '../src/config.js';

const databaseUrl = 'postgresql://shop:shop@localhost:5432/shop';

describe('getConfig', () => {
  it('uses port 8080 by default', () => {
    assert.deepEqual(getConfig({ DATABASE_URL: databaseUrl }), {
      port: DEFAULT_PORT,
      databaseUrl,
      monitoringDsn: undefined,
    });
  });

  it('treats an empty PORT as not set', () => {
    const config = getConfig({ PORT: '', DATABASE_URL: databaseUrl });

    assert.equal(config.port, DEFAULT_PORT);
  });

  it('reads PORT and DATABASE_URL from the environment', () => {
    assert.deepEqual(getConfig({ PORT: '9090', DATABASE_URL: databaseUrl }), {
      port: 9090,
      databaseUrl,
      monitoringDsn: undefined,
    });
  });

  it('reads an optional MONITORING_DSN from the environment', () => {
    const monitoringDsn = 'https://public-key@o1.ingest.sentry.io/1';

    assert.deepEqual(getConfig({
      DATABASE_URL: databaseUrl,
      MONITORING_DSN: `  ${monitoringDsn}  `,
    }), {
      port: DEFAULT_PORT,
      databaseUrl,
      monitoringDsn,
    });
  });

  it('treats an empty MONITORING_DSN as not set', () => {
    const config = getConfig({
      DATABASE_URL: databaseUrl,
      MONITORING_DSN: '   ',
    });

    assert.equal(config.monitoringDsn, undefined);
  });

  it('rejects an invalid PORT', () => {
    for (const port of ['0', '65536', 'abc', '80.5', '-1']) {
      assert.throws(
        () => getConfig({ PORT: port, DATABASE_URL: databaseUrl }),
        /PORT must be an integer between 1 and 65535/,
      );
    }
  });

  it('requires DATABASE_URL', () => {
    assert.throws(() => getConfig({}), /DATABASE_URL is required/);
    assert.throws(() => getConfig({ DATABASE_URL: '   ' }), /DATABASE_URL is required/);
  });

  it('rejects an invalid DATABASE_URL', () => {
    assert.throws(() => getConfig({ DATABASE_URL: 'not-a-url' }), /DATABASE_URL must be a valid URL/);
    assert.throws(
      () => getConfig({ DATABASE_URL: 'http://localhost:5432/shop' }),
      /postgres:\/\/ or postgresql:\/\//,
    );
  });
});
