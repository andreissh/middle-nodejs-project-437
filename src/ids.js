const numericIdPattern = /^[1-9]\d*$/;
const MAX_BIGINT = 9223372036854775807n;

export function parseBigIntId(value) {
  if (typeof value !== 'string' || !numericIdPattern.test(value)) {
    return null;
  }

  return BigInt(value) > MAX_BIGINT ? null : value;
}
