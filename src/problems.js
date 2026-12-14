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
