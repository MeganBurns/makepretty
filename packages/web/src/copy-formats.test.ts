import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { longestBacktickRun, toHtml, toMarkdown } from './copy-formats.js';
import { LIGHT_PALETTE } from './editor/palette.js';

// commands.yaml has no deprecated command yet: stub one (same approach as highlight.test.ts).
vi.mock('@makepretty/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@makepretty/core')>();
  return {
    ...actual,
    isCommand: (name: string) => name === 'oldcmd' || actual.isCommand(name),
    getCommand: (name: string) =>
      name === 'oldcmd'
        ? { name: 'oldcmd', category: 'streaming', args: [], deprecated: true, description: 'x' }
        : actual.getCommand(name),
  };
});

const runs = Number(process.env.FUZZ_RUNS) || 100;

// SPL-shaped fragments, heavy on the characters that matter for these formats: backticks, markup
// characters, quotes, entities and leading/trailing newlines.
const fragment = fc.constantFrom(
  '`',
  '``',
  '```',
  '````',
  '`m(1)`',
  '```c```',
  '<',
  '>',
  '&',
  '&amp;',
  '"',
  "'",
  '</pre>',
  '<script>alert(1)</script>',
  ']]>',
  '|',
  '[',
  ']',
  ' ',
  '\t',
  '\n',
  'index=web',
  'stats count by host',
  'eval x="a|b"',
  'rex "(?<f>\\d+)"',
  '$tok$',
  '‮',
  '​',
  '｜',
);
const splish = fc.array(fragment, { maxLength: 60 }).map((parts) => parts.join(''));
/** Anything CodeMirror can hand us: no `\r` (it splits lines on it) and no NUL (see toHtml). */
const editorText = fc
  .oneof(splish, fc.string({ unit: 'binary', maxLength: 300 }))
  .map((s) => s.replace(/[\r\0]/g, ''));

/**
 * Test-side stand-in for an HTML parser on our own output grammar (the e2e suite uses Chromium's).
 * Includes the parser rule that matters here: one newline straight after `<pre ...>` is dropped.
 */
function htmlToText(html: string): string {
  const open = /^<pre style="[^"]*">/.exec(html);
  expect(open).not.toBeNull();
  expect(html.endsWith('</pre>')).toBe(true);
  let body = html.slice(open![0].length);
  if (body.startsWith('\n')) body = body.slice(1);
  return body
    .replace(/<[^>]*>/g, '')
    .replace(/&(amp|lt|gt|quot|#39);/g, (_, n: string) =>
      n === 'amp' ? '&' : n === 'lt' ? '<' : n === 'gt' ? '>' : n === 'quot' ? '"' : "'",
    );
}

const allowedStyles = new Set<string>([LIGHT_PALETTE.block]);
const tokenStyles = Object.values(LIGHT_PALETTE.tokens);
for (const a of tokenStyles) {
  allowedStyles.add(a);
  for (const b of tokenStyles) allowedStyles.add(`${a};${b}`);
}

describe('longestBacktickRun', () => {
  it.each([
    ['', 0],
    ['no ticks', 0],
    ['`m`', 1],
    ['a ``` b `` c', 3],
    ['````x', 4],
  ])('%j → %d', (text, n) => {
    expect(longestBacktickRun(text)).toBe(n);
  });
});

describe('toMarkdown', () => {
  it('wraps a query without backticks in a three-backtick spl fence', () => {
    expect(toMarkdown('index=web | stats count')).toBe('```spl\nindex=web | stats count\n```\n');
  });

  it('does not add a second newline when the query already ends with one', () => {
    expect(toMarkdown('a\n')).toBe('```spl\na\n```\n');
  });

  it('handles an empty query', () => {
    expect(toMarkdown('')).toBe('```spl\n\n```\n');
  });

  it('keeps three backticks when the query has macros with single backticks', () => {
    expect(toMarkdown('`my_macro(1)` | stats count')).toMatch(/^```spl\n/);
  });

  it('uses four backticks when the query has a ```triple-backtick``` comment', () => {
    const q = 'index=web ```note: tidy later``` | stats count';
    expect(toMarkdown(q)).toBe(`\`\`\`\`spl\n${q}\n\`\`\`\`\n`);
  });

  it('uses five backticks when the query contains ````', () => {
    const q = 'search x ```` y';
    expect(toMarkdown(q)).toBe(`\`\`\`\`\`spl\n${q}\n\`\`\`\`\`\n`);
  });

  it('uses eleven backticks around a run of ten', () => {
    const md = toMarkdown('`'.repeat(10));
    expect(md.startsWith('`'.repeat(11) + 'spl\n')).toBe(true);
    expect(md.endsWith('\n' + '`'.repeat(11) + '\n')).toBe(true);
  });

  it('property: the fence is longer than any backtick run, and the body is the query', () => {
    fc.assert(
      fc.property(editorText, (text) => {
        const md = toMarkdown(text);
        const fence = /^`+/.exec(md)![0];
        expect(fence.length).toBeGreaterThanOrEqual(3);
        expect(fence.length).toBeGreaterThan(longestBacktickRun(text));
        // Content between the opening line and the closing fence line.
        const body = md.slice(fence.length + 'spl\n'.length, md.length - fence.length - 1);
        expect(body).toBe(text.endsWith('\n') ? text : `${text}\n`);
        expect(md.endsWith(`\n${fence}\n`)).toBe(true);
      }),
      { numRuns: runs },
    );
  });
});

describe('toHtml', () => {
  it('wraps the query in one inline-styled <pre> with coloured spans', () => {
    const html = toHtml('index=web | stats count');
    expect(html).toBe(
      `<pre style="${LIGHT_PALETTE.block}">` +
        '<span style="color:#1d1d1f;font-weight:600">index</span>' + // command position, unknown
        '<span style="color:#44494f">=</span>' +
        '<span style="color:#1d1d1f">web</span> ' +
        '<span style="color:#0b5cad;font-weight:600">|</span> ' +
        '<span style="color:#7a3b9e;font-weight:600">stats</span> ' +
        '<span style="color:#1d1d1f">count</span></pre>',
    );
  });

  it('never emits a class attribute (Outlook strips them) or anything but <pre>/<span>', () => {
    const html = toHtml('index=web "<b>" | eval x=1 ```c``` `m` $t$');
    expect(html).not.toContain('class=');
    for (const tag of html.match(/<\/?[a-z]+/g) ?? []) {
      expect(['<pre', '</pre', '<span', '</span']).toContain(tag);
    }
  });

  it.each([
    '<script>alert(1)</script>',
    'x</pre><img src=x onerror=alert(1)>',
    'search "</pre><script>x</script>"',
    'eval a="&amp;" b=\'<i>\'',
    `eval q="it's"`,
    'search "]]>"',
  ])('escapes markup in %j', (text) => {
    const html = toHtml(text);
    // With our own <pre>/<span> tags removed, no markup character may be left raw.
    const inner = html.replace(/<pre style="[^"]*">|<span style="[^"]*">|<\/span>|<\/pre>/g, '');
    expect(inner).not.toMatch(/[<>"]/);
    expect(htmlToText(html)).toBe(text);
  });

  it('escapes a quoted string as a whole token', () => {
    expect(toHtml('search "<b>&"')).toContain(
      '<span style="color:#8a4b08">&quot;&lt;b&gt;&amp;&quot;</span>',
    );
  });

  it('keeps a leading newline out of reach of the <pre> newline rule', () => {
    const html = toHtml('\nindex=web');
    expect(html.startsWith(`<pre style="${LIGHT_PALETTE.block}"><span>\n</span>`)).toBe(true);
    expect(htmlToText(html)).toBe('\nindex=web');
  });

  it('marks a deprecated command with both its colour and the wavy underline', () => {
    expect(toHtml('| oldcmd')).toContain(
      '<span style="color:#0b5cad;font-weight:600;text-decoration:underline wavy #b3261e">oldcmd</span>',
    );
  });

  it('keeps hidden characters as they are (warned about in the editor, never removed)', () => {
    expect(htmlToText(toHtml('a‮b​c'))).toBe('a‮b​c');
  });

  it('property: every style value comes from the palette table', () => {
    fc.assert(
      fc.property(editorText, (text) => {
        for (const m of toHtml(text).matchAll(/style="([^"]*)"/g)) {
          expect(allowedStyles.has(m[1]!), m[1]).toBe(true);
        }
      }),
      { numRuns: runs },
    );
  });

  it('property: the copied HTML read back as text equals the query exactly', () => {
    fc.assert(
      fc.property(editorText, (text) => {
        expect(htmlToText(toHtml(text))).toBe(text);
      }),
      { numRuns: runs },
    );
  });
});
