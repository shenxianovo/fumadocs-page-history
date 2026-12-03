import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { detectRelease, parseChangelog, readManifestVersion } from './release-changelog.mjs';

test('skips [Unreleased], preserves fenced headings, and strips bottom link refs', () => {
  const md = `# Changelog

## [Unreleased]

- Draft note

## [0.5.0-beta.1] - 2026-12-05

Intro paragraph.

\`\`\`markdown
## Not a version heading
\`\`\`

- Item one

## [0.4.3] - 2026-11-29

Stable release.

[0.5.0-beta.1]: https://example.com/releases/tag/v0.5.0-beta.1
[0.4.3]: https://example.com/releases/tag/v0.4.3
`;

  const parsed = parseChangelog(md);
  assert.equal(parsed.entries.length, 2);
  assert.equal(parsed.latest.version, '0.5.0-beta.1');
  assert.equal(parsed.latest.date, '2026-12-05');
  assert.equal(parsed.latest.prerelease, true);
  assert.match(parsed.latest.notes, /## Not a version heading/);
  assert.equal(parsed.entries[1].version, '0.4.3');
  assert.equal(parsed.entries[1].prerelease, false);
  assert.equal(parsed.entries[1].notes, 'Stable release.');
});

test('rejects malformed headings, duplicate versions, and empty bodies', () => {
  assert.throws(
    () => parseChangelog('# Changelog\n\n## [v0.5.0]\n\n- Oops\n'),
    /Invalid CHANGELOG\.md heading/,
  );
  assert.throws(
    () => parseChangelog('# Changelog\n\n## [0.5.0]\n\n- A\n\n## [0.5.0]\n\n- B\n'),
    /Duplicate version/,
  );
  assert.throws(() => parseChangelog('# Changelog\n\n## [0.5.0]\n\n## [0.4.3]\n\n- A\n'), /empty/);
  assert.throws(
    () => parseChangelog('# Changelog\n\n## [0.4.3]\n\n- A\n\n## [Unreleased]\n'),
    /must appear before/,
  );
});

test('detectRelease verifies package.json, distinguishes prereleases, and skips tagged versions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fph-changelog-'));
  try {
    writeFileSync(
      join(dir, 'CHANGELOG.md'),
      '# Changelog\n\n## [Unreleased]\n\n## [0.5.0-beta.1] - 2026-12-05\n\n- Beta notes\n',
    );
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ name: 'fumadocs-page-history', version: '0.5.0-beta.1' }),
    );

    assert.equal(readManifestVersion(join(dir, 'package.json')), '0.5.0-beta.1');

    const fresh = detectRelease({
      cwd: dir,
      manifestPath: 'package.json',
      checkTag: () => false,
    });
    assert.equal(fresh.shouldRelease, true);
    assert.equal(fresh.tag, 'v0.5.0-beta.1');
    assert.equal(fresh.prerelease, true);
    assert.equal(fresh.distTag, 'next');

    const tagged = detectRelease({
      cwd: dir,
      manifestPath: 'package.json',
      checkTag: () => true,
    });
    assert.equal(tagged.shouldRelease, false);

    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ name: 'fumadocs-page-history', version: '0.4.3' }),
    );
    assert.throws(
      () =>
        detectRelease({
          cwd: dir,
          manifestPath: 'package.json',
          checkTag: () => false,
        }),
      /does not match/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
