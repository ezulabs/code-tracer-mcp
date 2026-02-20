// Patterns for HTTP candidate detection
const HTTP_DIRECT_CALLEES = new Set(['fetch', 'axios', 'ky', 'got']);
const HTTP_METHODS = new Set(['get', 'post', 'put', 'delete', 'patch']);
const HTTP_OBJECT_PATTERNS = /(?:client|api|http|request)/i;

/**
 * Determines whether a callee string looks like an HTTP call.
 *
 * Detection patterns:
 * - Direct callees: fetch, axios, ky, got
 * - Method patterns: axios.get, axios.post, axios.put, axios.delete, axios.patch
 * - Wildcard: *.get/post/put/delete/patch where * contains client, api, http, or request (case insensitive)
 */
export function isHttpCallCandidate(callee: string): boolean {
  if (HTTP_DIRECT_CALLEES.has(callee)) return true;

  const dotIdx = callee.lastIndexOf('.');
  if (dotIdx === -1) return false;

  const obj = callee.slice(0, dotIdx);
  const method = callee.slice(dotIdx + 1);

  if (HTTP_DIRECT_CALLEES.has(obj) && HTTP_METHODS.has(method)) return true;
  if (HTTP_METHODS.has(method) && HTTP_OBJECT_PATTERNS.test(obj)) return true;

  return false;
}
