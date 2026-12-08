/** Plain (non-client) helpers shared by client components and Markdown forms. */
export function safeURL(value?: string): string | undefined {
  // Reject control characters that could disguise a URL scheme.
  // oxlint-disable-next-line no-control-regex
  if (!value || /[\u0000-\u0020\\]/.test(value)) return undefined;
  return /^(https?:\/\/|\/(?!\/)|#)/i.test(value) ? value : undefined;
}
