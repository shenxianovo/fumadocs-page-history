import { getContributors, type HistoryAuthor, type HistoryCommit } from '../index';
import { builtinText, headingLabel, type GitChangelogLabels } from '../labels';
import { safeURL } from './url';

/**
 * Markdown forms for `renderToMarkdown()` of `fumadocs-core/server` (processed Markdown).
 * They run outside React and the translation provider, so labels come from `labels`
 * or the bundled presets for `locale`.
 */
interface MarkdownOptions {
  commits: readonly HistoryCommit[];
  authors?: readonly HistoryAuthor[];
  locale?: string;
  labels?: GitChangelogLabels;
}

const singleLine = (text: string) => text.replace(/\s*[\r\n]\s*/g, ' ');

const link = (text: string, href?: string) => {
  const safe = safeURL(href);
  if (!safe) return text;
  const label = text.replace(/[\\[\]]/gu, '\\$&');
  const destination = safe.replace(/[()]/g, '\\$&').replace(/[<>\s]/gu, encodeURIComponent);
  return `[${label}](${destination})`;
};

function authorName(author: HistoryAuthor, locale: string) {
  return author.i18n?.[locale] ?? author.i18n?.[locale.split('-')[0]] ?? author.name;
}

export function contributorsMarkdown({
  commits,
  authors = [],
  locale = 'en',
  labels,
  hideContributorsHeader = false,
}: MarkdownOptions & { hideContributorsHeader?: boolean }): string {
  const contributors = getContributors(commits, authors);
  const lines = contributors.length
    ? contributors.map((author) => `- ${link(singleLine(authorName(author, locale)), author.url)}`)
    : [builtinText('No contributors yet.', locale)];
  const heading = hideContributorsHeader
    ? ''
    : `## ${singleLine(headingLabel('contributors', locale, labels))}\n\n`;
  return `\n${heading}${lines.join('\n')}\n\n`;
}

export function changelogMarkdown({
  commits,
  authors,
  locale = 'en',
  labels,
  showContributors = true,
  hideChangelogHeader = false,
  hideChangelogNoChangesText = false,
  hideContributorsHeader = false,
  numCommitHashLetters = 7,
}: MarkdownOptions & {
  showContributors?: boolean;
  hideChangelogHeader?: boolean;
  hideChangelogNoChangesText?: boolean;
  hideContributorsHeader?: boolean;
  numCommitHashLetters?: number;
}): string {
  const hashLength =
    Number.isSafeInteger(numCommitHashLetters) && numCommitHashLetters > 0
      ? numCommitHashLetters
      : 7;
  const newest = [...commits].sort(
    (a, b) => Date.parse(b.date) - Date.parse(a.date) || a.sha.localeCompare(b.sha),
  );
  const lines = newest.map((commit) => {
    const date = new Date(commit.date);
    const day = Number.isNaN(date.getTime()) ? commit.date : date.toISOString().slice(0, 10);
    const message = singleLine(commit.message);
    return `- ${link(`\`${commit.sha.slice(0, hashLength)}\``, commit.url)} ${message} (${day})`;
  });
  if (!lines.length && !hideChangelogNoChangesText)
    lines.push(builtinText('No history yet.', locale));
  const heading = hideChangelogHeader
    ? ''
    : `## ${singleLine(headingLabel('history', locale, labels))}\n\n`;
  return `${
    showContributors
      ? contributorsMarkdown({ commits, authors, locale, labels, hideContributorsHeader })
      : ''
  }\n${heading}${lines.join('\n')}\n\n`;
}
