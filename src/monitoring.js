import * as Sentry from '@sentry/node';

const SENSITIVE_KEY_PATTERN = /(password|passwd|pwd|passphrase|cookie|authorization|proxy-authorization|token|secret|dsn|database[_-]?url|connection[_-]?string|session[_-]?id|sessionid|api[_-]?key|credential)/i;
const CONNECTION_STRING_PATTERN = /postgres(?:ql)?:\/\/[^\s"'`]+/gi;
const SAFE_REQUEST_HEADERS = [
  'accept',
  'accept-encoding',
  'content-length',
  'content-type',
  'host',
  'user-agent',
];
const SAFE_REQUEST_HEADER_NAMES = new Set(SAFE_REQUEST_HEADERS);
const DISABLED_INTEGRATIONS = new Set(['Fastify', 'LocalVariables', 'LocalVariablesAsync']);
const knownSecrets = new Set();

const addSecret = (value, target = knownSecrets) => {
  if (typeof value !== 'string') {
    return;
  }

  const normalized = value.trim();

  if (normalized.length >= 4) {
    target.add(normalized);
  }
};

const registerDatabaseUrlSecrets = (value) => {
  if (typeof value !== 'string' || value.trim() === '') {
    return;
  }

  const databaseUrl = value.trim();

  addSecret(databaseUrl);

  try {
    const parsed = new URL(databaseUrl);

    if (!parsed.password) {
      return;
    }

    addSecret(parsed.password);

    try {
      addSecret(decodeURIComponent(parsed.password));
    } catch {
      addSecret(parsed.password);
    }
  } catch {
    // The raw string is already registered as a secret.
  }
};

const stripQueryString = (value) => {
  if (typeof value !== 'string') {
    return value;
  }

  const separatorIndex = value.search(/[?#]/);

  return separatorIndex === -1 ? value : value.slice(0, separatorIndex);
};

const collectLeafValues = (value, target) => {
  if (typeof value === 'string') {
    addSecret(value, target);
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      collectLeafValues(item, target);
    }
    return;
  }

  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) {
      collectLeafValues(item, target);
    }
  }
};

const collectSensitiveObjectValues = (value, target) => {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectSensitiveObjectValues(item, target);
    }
    return;
  }

  if (!value || typeof value !== 'object') {
    return;
  }

  for (const [key, item] of Object.entries(value)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      collectLeafValues(item, target);
    } else {
      collectSensitiveObjectValues(item, target);
    }
  }
};

const collectCookieHeaderValues = (headerValue, target) => {
  if (typeof headerValue !== 'string') {
    collectLeafValues(headerValue, target);
    return;
  }

  addSecret(headerValue, target);

  for (const pair of headerValue.split(';')) {
    const separatorIndex = pair.indexOf('=');

    if (separatorIndex !== -1) {
      addSecret(pair.slice(separatorIndex + 1), target);
    }
  }
};

const collectRequestSecrets = (request, target) => {
  if (request.cookies && typeof request.cookies === 'object') {
    for (const value of Object.values(request.cookies)) {
      collectLeafValues(value, target);
    }
  }

  if (request.headers && typeof request.headers === 'object') {
    for (const [name, value] of Object.entries(request.headers)) {
      if (name.toLowerCase() === 'cookie') {
        collectCookieHeaderValues(value, target);
      } else if (SENSITIVE_KEY_PATTERN.test(name)) {
        collectLeafValues(value, target);
      }
    }
  }

  if (request.data !== undefined) {
    let data = request.data;

    if (typeof data === 'string') {
      try {
        data = JSON.parse(data);
      } catch {
        data = null;
      }
    }

    collectSensitiveObjectValues(data, target);
  }
};

const redactString = (value, localSecrets) => {
  const secrets = [...knownSecrets, ...localSecrets]
    .filter(Boolean)
    .sort((left, right) => right.length - left.length);
  let result = value.replace(CONNECTION_STRING_PATTERN, '[Filtered]');

  for (const secret of secrets) {
    if (result.includes(secret)) {
      result = result.split(secret).join('[Filtered]');
    }
  }

  return result;
};

const sanitizeValue = (value, localSecrets, seen = new WeakSet()) => {
  if (typeof value === 'string') {
    return redactString(value, localSecrets);
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, localSecrets, seen));
  }

  if (!value || typeof value !== 'object') {
    return value;
  }

  if (seen.has(value)) {
    return '[Circular]';
  }

  seen.add(value);

  const sanitized = {};

  for (const [key, item] of Object.entries(value)) {
    sanitized[key] = SENSITIVE_KEY_PATTERN.test(key)
      ? '[Filtered]'
      : sanitizeValue(item, localSecrets, seen);
  }

  seen.delete(value);

  return sanitized;
};

export function sanitizeSentryEvent(event) {
  if (!event || typeof event !== 'object') {
    return event;
  }

  const localSecrets = new Set();

  if (event.request && typeof event.request === 'object') {
    collectRequestSecrets(event.request, localSecrets);

    delete event.request.cookies;
    delete event.request.data;
    delete event.request.env;
    delete event.request.query_string;

    if (event.request.headers && typeof event.request.headers === 'object') {
      const safeHeaders = {};

      for (const [name, value] of Object.entries(event.request.headers)) {
        const normalizedName = name.toLowerCase();

        if (SAFE_REQUEST_HEADER_NAMES.has(normalizedName)) {
          safeHeaders[normalizedName] = redactString(String(value), localSecrets);
        }
      }

      event.request.headers = safeHeaders;
    }

    if (typeof event.request.url === 'string') {
      event.request.url = redactString(
        stripQueryString(event.request.url),
        localSecrets,
      );
    }
  }

  delete event.sdkProcessingMetadata;

  return sanitizeValue(event, localSecrets);
}

const buildNormalizedRequest = (request) => {
  const headers = {};

  for (const name of SAFE_REQUEST_HEADERS) {
    const value = request.headers?.[name];

    if (value !== undefined) {
      headers[name] = Array.isArray(value) ? value.join(', ') : String(value);
    }
  }

  return {
    method: request.method,
    url: stripQueryString(request.url),
    headers,
  };
};

export function initMonitoring(dsn) {
  if (typeof dsn !== 'string' || dsn.trim() === '') {
    return false;
  }

  addSecret(dsn);
  registerDatabaseUrlSecrets(process.env.DATABASE_URL);

  Sentry.init({
    dsn: dsn.trim(),
    tracesSampleRate: 0.0,
    integrations: (integrations) => integrations.filter(
      (integration) => !DISABLED_INTEGRATIONS.has(integration.name),
    ),
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: {
        request: { allow: SAFE_REQUEST_HEADERS },
        response: false,
      },
      httpBodies: [],
      urlQueryParams: false,
      graphQL: {
        document: false,
        variables: false,
      },
      genAI: {
        inputs: false,
        outputs: false,
      },
      mcp: {
        inputs: false,
        outputs: false,
      },
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
    },
    beforeSend: sanitizeSentryEvent,
  });

  return true;
}

export function captureUnexpectedError(error, request) {
  if (!Sentry.isInitialized()) {
    return false;
  }

  Sentry.withScope((scope) => {
    if (request) {
      const normalizedRequest = buildNormalizedRequest(request);
      const route = request.routeOptions?.url || normalizedRequest.url;

      scope.setSDKProcessingMetadata({ normalizedRequest });
      scope.setTransactionName(`${request.method} ${route}`);
      scope.setTag('http.method', request.method);

      if (route) {
        scope.setTag('http.route', route);
      }
    }

    Sentry.captureException(error);
  });

  return true;
}

export async function flushMonitoring(timeout = 2000) {
  if (!Sentry.isInitialized()) {
    return true;
  }

  return Sentry.flush(timeout);
}
