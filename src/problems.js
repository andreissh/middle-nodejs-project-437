export function createProblem(type, title, status, extensions = {}) {
  return {
    ...extensions,
    type: `/problems/${type}`,
    title,
    status,
  };
}

export function notFoundProblem(extensions = {}) {
  return createProblem('not-found', 'Resource not found', 404, extensions);
}

export function unauthorizedProblem(extensions = {}) {
  return createProblem('unauthorized', 'Unauthorized', 401, extensions);
}

export function validationProblem(extensions = {}) {
  return createProblem('validation-error', 'Validation error', 400, extensions);
}

export function emailTakenProblem(extensions = {}) {
  return createProblem('email-taken', 'Email already taken', 409, extensions);
}

export function invalidCredentialsProblem(extensions = {}) {
  return createProblem('invalid-credentials', 'Invalid credentials', 401, extensions);
}

export function addressRequiredProblem(extensions = {}) {
  return createProblem('address-required', 'Address required', 400, extensions);
}

export function unavailableItemsProblem(unavailableProductIds) {
  return createProblem(
    'unavailable-items',
    'Some items are unavailable',
    400,
    { unavailableProductIds },
  );
}
