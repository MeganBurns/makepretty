// security.txt is generated from packages/web/build/security.txt + package.json "repository".
// These tests keep the repo slug in one place and fail CI well before security.txt expires
// (RFC 9116 requires a future Expires date), as a renewal reminder.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  parseRepoUrl,
  renderSecurityTxt,
  repoUrl,
  securityTxtContent,
} from '../packages/web/build/security-txt.ts';

const ROOT = join(import.meta.dirname, '..');
const MIN_DAYS_LEFT = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

describe('repository URL', () => {
  it('accepts the usual package.json forms', () => {
    const want = 'https://github.com/owner/my.repo';
    expect(parseRepoUrl('https://github.com/owner/my.repo')).toBe(want);
    expect(parseRepoUrl({ type: 'git', url: 'git+https://github.com/owner/my.repo.git' })).toBe(
      want,
    );
  });

  it('rejects anything that is not a GitHub https URL', () => {
    for (const bad of [undefined, '', 'github:owner/repo', 'https://evil.example/owner/repo']) {
      expect(() => parseRepoUrl(bad)).toThrow(/repository/);
    }
  });

  it('is written only in package.json (SECURITY.md is checked below)', () => {
    const slug = repoUrl().slice('https://github.com/'.length);
    const files = execFileSync('git', ['grep', '-l', '-i', '-F', slug], { cwd: ROOT })
      .toString()
      .split('\n')
      .filter(Boolean)
      .sort();
    expect(files).toEqual(['SECURITY.md', 'package.json']);
  });

  it('SECURITY.md links to the advisories page of the package.json repo', () => {
    const text = readFileSync(join(ROOT, 'SECURITY.md'), 'utf8');
    const links = text.match(/https:\/\/github\.com\/[^\s>)]+/g) ?? [];
    expect(links).toEqual([`${repoUrl()}/security/advisories/new`]);
  });
});

describe('security.txt', () => {
  const text = securityTxtContent();

  it('drops template notes and fills every placeholder', () => {
    expect(renderSecurityTxt('# note\nContact: %REPO_URL%/x\n', 'https://r')).toBe(
      'Contact: https://r/x\n',
    );
    expect(text).not.toMatch(/^#|%/m);
  });

  it('has Contact and Policy lines for the package.json repo', () => {
    expect(text).toContain(`Contact: ${repoUrl()}/security/advisories/new\n`);
    expect(text).toContain(`Policy: ${repoUrl()}/blob/main/SECURITY.md\n`);
  });

  it(`expires at least ${MIN_DAYS_LEFT} days from now`, () => {
    const match = /^Expires: (\S+)$/m.exec(text);
    expect(match, 'Expires line missing').not.toBeNull();
    const expires = Date.parse(match[1]);
    expect(Number.isNaN(expires), `unparseable Expires: ${match[1]}`).toBe(false);
    const daysLeft = Math.floor((expires - Date.now()) / DAY_MS);
    expect(
      daysLeft,
      `security.txt expires in ${daysLeft} days: set Expires in packages/web/build/security.txt to about a year from today`,
    ).toBeGreaterThanOrEqual(MIN_DAYS_LEFT);
  });
});
