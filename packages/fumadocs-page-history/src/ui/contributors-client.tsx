'use client';

import { useTranslations } from '@fuma-translate/react';
import { Heading } from 'fumadocs-ui/components/heading';
import { getContributors } from '../index';
import type { GitContributorsProps } from './contributors';
import { Author } from './shared';
import { GitChangelogLabel } from './label';

/** The rendered contributors; `GitContributors` renders it outside processed Markdown. */
export function GitContributorsClient({
  commits,
  authors = [],
  locale = 'en',
  hideContributorsHeader = false,
  id,
  className = '',
  labels,
}: GitContributorsProps) {
  const headingId = id ?? 'git-contributors';
  const t = useTranslations({ note: 'git changelog' });
  const contributors = getContributors(commits, authors);
  return (
    <section
      className={`fgc fgc-section fgc-contributors ${className}`}
      aria-labelledby={hideContributorsHeader ? undefined : headingId}
      aria-label={hideContributorsHeader ? (labels?.contributors ?? t('Contributors')) : undefined}
      data-git-contributors
    >
      {!hideContributorsHeader && (
        <Heading as="h2" id={headingId} className="fgc-heading">
          <GitChangelogLabel section="contributors">{labels?.contributors}</GitChangelogLabel>
        </Heading>
      )}
      {contributors.length ? (
        <ul className="fgc-author-list not-prose">
          {contributors.map((author) => (
            <li
              key={author.url ?? author.name}
              className="fgc-contributor"
              title={`${author.commitsCount} ${author.commitsCount === 1 ? t('Commit') : t('Commits')}`}
            >
              <Author author={author} locale={locale} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="fgc-empty">{t('No contributors yet.')}</p>
      )}
    </section>
  );
}
