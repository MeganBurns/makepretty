import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CSP_POLICY, parseCsp } from './html-plugins.ts';
import { bannerFor, OFFLINE_NOTICES_WHERE } from './notices.ts';
import {
  inlineOffline,
  noticesComment,
  offlineCsp,
  offlineProblems,
  sha256Source,
} from './offline.ts';

const SITE = 'https://example.test/app/';
const REPO = 'https://github.com/owner/repo';
// A notices text in the real layout (notices.ts renderNotices), with a tag-like email address.
const NOTICES = [
  'makepretty 1.2.3 — licence notices',
  '',
  '==== makepretty ====',
  '',
  'MIT License',
  '',
  '==== pkg-a 1.0.0 (MIT) ====',
  '',
  'Copyright (C) 2020 by Someone <someone@example.test>',
  'Permission is hereby granted, free of charge, to any person.',
  '',
].join('\n');
const EXPECT = {
  site: SITE,
  repo: REPO,
  version: '1.2.3',
  notices: NOTICES,
  packages: ['pkg-a@1.0.0'],
};

const PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>x</title>
    <script src="./assets/theme-init.js"></script>
    <script type="module" crossorigin src="./assets/index.js"></script>
    <link rel="modulepreload" crossorigin href="./assets/chunk.js">
    <link rel="stylesheet" crossorigin href="./assets/style.css">
  </head>
  <body>
    <a href="${SITE}about.html">About</a> <a href="${REPO}/releases">Changelog</a> <a href="#main">Skip</a>
    <p>Not affiliated with or endorsed by Splunk LLC or Cisco.</p>
    <p class="version">v1.2.3 · style v1 · dictionary 2026-12</p>
  </body>
</html>
`;
const FILES: Record<string, string> = {
  './assets/theme-init.js': '(() => { document.documentElement.dataset.theme = "dark"; })();\n',
  // Tag-like strings inside code are fine: only the markup is checked for tags.
  './assets/index.js':
    `${bannerFor(OFFLINE_NOTICES_WHERE)}\n` +
    'const html = `<pre style="x" onclick="y">`; const re = /a$1b/;\n//# sourceMappingURL=index.js.map\n',
  './assets/style.css': 'body { color: red; }\n',
};
const read = (path: string): string => {
  const text = FILES[path];
  if (text === undefined) throw new Error(`no ${path}`);
  return text;
};
const built = (): string => inlineOffline(PAGE, read, NOTICES);

describe('sha256Source', () => {
  it('is the CSP hash source of the exact UTF-8 text', () => {
    const digest = createHash('sha256').update('é', 'utf8').digest('base64');
    expect(sha256Source('é')).toBe(`'sha256-${digest}'`);
  });
});

describe('offlineCsp', () => {
  it("keeps the site policy's rules, with scripts by hash only and nothing to connect to", () => {
    const csp = parseCsp(offlineCsp(["'sha256-a'", "'sha256-b'"]));
    const site = parseCsp(CSP_POLICY);
    expect(csp.get('script-src')).toEqual(["'sha256-a'", "'sha256-b'"]);
    expect(csp.get('connect-src')).toEqual(["'none'"]);
    expect(csp.get('style-src')).toEqual(["'unsafe-inline'"]);
    for (const same of ['default-src', 'base-uri', 'form-action', 'trusted-types'])
      expect(csp.get(same)).toEqual(site.get(same));
    expect(csp.get('require-trusted-types-for')).toEqual(["'script'"]);
  });

  it('refuses an empty script list', () => {
    expect(() => offlineCsp([])).toThrow(/no inline scripts/);
  });
});

describe('inlineOffline', () => {
  it('inlines every script and stylesheet, drops preloads, and hashes each script exactly', () => {
    const html = built();
    expect(html).not.toMatch(/<script[^>]*\ssrc=|<link\b/);
    expect(html).not.toContain('sourceMappingURL');
    // `$1` in code must survive (no replacement-pattern expansion).
    expect(html).toContain('const re = /a$1b/;');
    expect(html).toContain('<style>body { color: red; }\n</style>');
    const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
    expect(scripts).toHaveLength(2);
    const csp = /content="([^"]*)"/.exec(html)![1]!;
    expect(parseCsp(csp).get('script-src')).toEqual(scripts.map(sha256Source));
    // The policy comes straight after <meta charset>, before anything loads.
    expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('<script'));
  });

  it('refuses code that could end its element early', () => {
    for (const [path, text] of [
      ['./assets/index.js', 'x = "</script>"'],
      ['./assets/index.js', 'x = "<!--"'],
      ['./assets/style.css', 'a::after { content: "</style>" }'],
      ['./assets/style.css', '<!-- x -->'],
    ] as const)
      expect(() => inlineOffline(PAGE, (p) => (p === path ? text : read(p)), NOTICES)).toThrow(
        /can't be inlined/,
      );
  });

  it('refuses a page without <meta charset>, or with something loading before it', () => {
    expect(() =>
      inlineOffline(PAGE.replace('<meta charset="utf-8" />', ''), read, NOTICES),
    ).toThrow(/meta charset/);
    const late = PAGE.replace('<meta charset="utf-8" />', '').replace(
      '<title>',
      '<link rel="stylesheet" href="./assets/style.css"><meta charset="utf-8"><title>',
    );
    expect(() => inlineOffline(late, read, NOTICES)).toThrow(/must come before/);
  });

  it('refuses a <link> it does not know how to inline', () => {
    const icon = PAGE.replace('<title>', '<link rel="icon" href="./favicon.svg"><title>');
    expect(() => inlineOffline(icon, read, NOTICES)).toThrow(/unexpected link/);
  });
});

describe('offlineProblems', () => {
  it('passes a correctly built file', () => {
    expect(offlineProblems(built(), EXPECT)).toEqual([]);
  });

  it('catches a script changed after hashing, and a hash with no script', () => {
    const changed = built().replace('dataset.theme = "dark"', 'dataset.theme = "evil"');
    expect(offlineProblems(changed, EXPECT).join('\n')).toMatch(/is not in script-src/);
    expect(offlineProblems(changed, EXPECT).join('\n')).toMatch(/matches no script/);
  });

  it.each([
    ['an external script', '<script src="https://cdn.test/x.js"></script>', /external script/],
    ['a stylesheet link', '<link rel="stylesheet" href="x.css">', /<link>/],
    ['an event handler', '<img src="data:," onerror="alert(1)">', /event-handler/],
    ['a javascript: URL', '<a href="javascript:alert(1)">x</a>', /javascript:/],
    ['an image from elsewhere', '<img src="https://img.test/x.png">', /URL outside the file/],
    ['a link to another site', '<a href="https://evil.test/">x</a>', /URL outside the file/],
    ['a relative link', '<a href="about.html">x</a>', /URL outside the file/],
    ['an un-hashed inline script', '<script>alert(1)</script>', /is not in script-src/],
    ['a placeholder', '%APP_VERSION%', /placeholder/],
  ])('catches %s', (_, extra, problem) => {
    const html = built().replace('</body>', `${extra}</body>`);
    expect(offlineProblems(html, EXPECT).join('\n')).toMatch(problem);
  });

  it("catches 'unsafe-inline' or 'unsafe-eval' in script-src, and a changed policy", () => {
    for (const loosen of ["'unsafe-inline'", "'unsafe-eval'"]) {
      const html = built().replace('script-src ', `script-src ${loosen} `);
      expect(offlineProblems(html, EXPECT).join('\n')).toMatch(/hashes only/);
    }
    const html = built().replace("connect-src 'none'", "connect-src 'self'");
    expect(offlineProblems(html, EXPECT)).toContain(
      'security policy differs from offlineCsp() (ADR 0015)',
    );
  });

  it('catches a stylesheet that loads something, a missing disclaimer and a wrong version', () => {
    const css = built().replace('color: red;', 'background: url(https://x.test/a.png);');
    expect(offlineProblems(css, EXPECT).join('\n')).toMatch(/stylesheet loads https:\/\/x\.test/);
    const bare = built().replace('Not affiliated', 'Affiliated');
    expect(offlineProblems(bare, EXPECT).join('\n')).toMatch(/disclaimer/);
    expect(offlineProblems(built(), { ...EXPECT, version: '9.9.9' }).join('\n')).toMatch(
      /not v9\.9\.9/,
    );
  });

  it('catches a missing or duplicated policy, and a missing referrer tag', () => {
    const none = built().replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '');
    expect(offlineProblems(none, EXPECT).join('\n')).toMatch(/found 0/);
    const meta = /<meta http-equiv="Content-Security-Policy"[^>]*>/.exec(built())![0];
    const twice = built().replace(meta, meta + meta);
    expect(offlineProblems(twice, EXPECT).join('\n')).toMatch(/found 2/);
    const noReferrer = built().replace(/<meta name="referrer"[^>]*>/, '');
    expect(offlineProblems(noReferrer, EXPECT).join('\n')).toMatch(/referrer/);
  });
});

describe('licence notices (ADR 0015)', () => {
  it('go in one comment after the security tags and before any script, without changing hashes', () => {
    const html = built();
    const at = html.indexOf(noticesComment(NOTICES));
    expect(at).toBeGreaterThan(html.indexOf('<meta name="referrer"'));
    expect(at).toBeLessThan(html.indexOf('<script'));
    const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
    const csp = /content="([^"]*)"/.exec(html)![1]!;
    expect(parseCsp(csp).get('script-src')).toEqual(scripts.map(sha256Source));
    // The e-mail address inside the comment is not taken for a tag.
    expect(offlineProblems(html, EXPECT)).toEqual([]);
  });

  it('refuse text that would end or break the comment', () => {
    for (const bad of ['a --> b', 'a <!-- b', 'a --!> b', '> a', '<script>x'])
      expect(() => inlineOffline(PAGE, read, bad)).toThrow(/can't go in a comment/);
  });

  it('are checked: missing, edited, incomplete, or a script without the banner', () => {
    const missing = built().replace(noticesComment(NOTICES), '');
    expect(offlineProblems(missing, EXPECT).join('\n')).toMatch(/notices comment missing/);
    const edited = built().replace('Someone', 'Nobody');
    expect(offlineProblems(edited, EXPECT).join('\n')).toMatch(
      /notices comment missing or changed/,
    );
    const more = { ...EXPECT, packages: ['pkg-a@1.0.0', 'pkg-b@2.0.0'] };
    expect(offlineProblems(built(), more).join('\n')).toMatch(/lack pkg-b@2\.0\.0/);
    const noBanner = built().replace(bannerFor(OFFLINE_NOTICES_WHERE), '/* x */');
    expect(offlineProblems(noBanner, EXPECT).join('\n')).toMatch(/licence banner/);
  });
});
