export function normalizeWorkspaceEndpoint(endpoint = '/api/page-changes'): string {
  if (/^(?:[a-z][a-z\d+.-]*:)?\/\//i.test(endpoint) || endpoint.startsWith('/')) {
    return endpoint;
  }
  return `/${endpoint}`;
}
