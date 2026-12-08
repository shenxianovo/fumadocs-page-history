import { zhCN } from './i18n';

/** Heading text that replaces the translated section labels, for both the page and its TOC. */
export interface GitChangelogLabels {
  contributors?: string;
  history?: string;
}

const chinese = zhCN().value as Record<string, string>;

/**
 * Text for outputs rendered outside the translation provider, like the data TOC of
 * `@fumadocs/astro` and processed Markdown: the bundled Chinese preset for Simplified
 * Chinese locales, otherwise the English source text.
 */
export function builtinText(text: string, locale?: string): string {
  const normalized = locale?.toLowerCase() ?? '';
  const zh = normalized === 'zh' || /^zh-(?:cn|hans|sg)(?:-|$)/.test(normalized);
  return (zh && chinese[`${text}(git changelog)`]) || text;
}

export function headingLabel(
  section: keyof GitChangelogLabels,
  locale?: string,
  labels?: GitChangelogLabels,
): string {
  return (
    labels?.[section] ??
    builtinText(section === 'contributors' ? 'Contributors' : 'Page history', locale)
  );
}
