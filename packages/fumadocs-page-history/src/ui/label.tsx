'use client';

import { useTranslations } from '@fuma-translate/react';

/** Shared translated labels for the rendered sections and the compiled table of contents. */
export function GitChangelogLabel({
  section,
  children,
}: {
  section: 'contributors' | 'history';
  /** Fixed text in place of the translation, from `display.labels`. */
  children?: string;
}) {
  const t = useTranslations({ note: 'git changelog' });
  if (children !== undefined) return children;
  return section === 'contributors' ? t('Contributors') : t('Page history');
}
