'use client';

import { useTranslations } from '@fuma-translate/react';

/** Shared translated labels for the rendered sections and the compiled table of contents. */
export function GitChangelogLabel({
  section,
  label,
}: {
  section: 'contributors' | 'history';
  /** Fixed text in place of the translation, from `display.labels`. */
  label?: string;
}) {
  const t = useTranslations({ note: 'git changelog' });
  if (label !== undefined) return label;
  return section === 'contributors' ? t('Contributors') : t('Page history');
}
