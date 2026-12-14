export const DEFAULT_PORT = 8080;

const parsePort = (value) => {
  if (value === undefined || String(value).trim() === '') {
    return DEFAULT_PORT;
  }

  const normalized = String(value).trim();
  const port = Number(normalized);

  if (!/^\d+$/.test(normalized) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }

  return port;
};

const parseDatabaseUrl = (value) => {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error('DATABASE_URL is required');
  }

  const databaseUrl = value.trim();
  let parsed;

  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error('DATABASE_URL must be a valid URL');
  }

  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('DATABASE_URL must use the postgres:// or postgresql:// protocol');
  }

  return databaseUrl;
};

const parseOptionalString = (value) => {
  if (typeof value !== 'string' || value.trim() === '') {
    return undefined;
  }

  return value.trim();
};

export function getConfig(env = process.env) {
  return {
    port: parsePort(env.PORT),
    databaseUrl: parseDatabaseUrl(env.DATABASE_URL),
    monitoringDsn: parseOptionalString(env.MONITORING_DSN),
  };
}
