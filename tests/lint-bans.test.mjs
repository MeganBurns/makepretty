// Proves the CLAUDE.md §6 lint bans actually fire, so a config change can't silently disable them.
import { ESLint } from 'eslint';
import noUnsanitized from 'eslint-plugin-no-unsanitized';
import { describe, expect, it } from 'vitest';
import { banRules } from '../eslint.bans.js';

const eslint = new ESLint({
  overrideConfigFile: true,
  overrideConfig: [noUnsanitized.configs.recommended, { rules: banRules }],
});

async function errorRules(code) {
  const [result] = await eslint.lintText(code);
  return result.messages.filter((m) => m.severity === 2).map((m) => m.ruleId);
}

const banned = {
  innerHTML: 'el.innerHTML = x;',
  'innerHTML literal': "el.innerHTML = '<b>hi</b>';",
  outerHTML: 'el.outerHTML = x;',
  insertAdjacentHTML: "el.insertAdjacentHTML('beforeend', x);",
  'document.write': 'document.write(x);',
  'document.writeln': 'document.writeln(x);',
  eval: 'eval(x);',
  'new Function': "new Function('return 1');",
  'Function()': "Function('return 1');",
  'string setTimeout': "setTimeout('alert(1)', 10);",
  'string setInterval': 'setInterval(`tick()`, 10);',
  // eslint-disable-next-line no-script-url -- intentional sample input for the ban test
  'javascript: URL': "a.href = 'javascript:alert(1)';",
};

describe('§6 lint bans', () => {
  for (const [name, code] of Object.entries(banned)) {
    it(`rejects ${name}`, async () => {
      expect(await errorRules(code)).not.toHaveLength(0);
    });
  }

  it('allows safe code', async () => {
    expect(await errorRules('el.textContent = x; setTimeout(() => f(), 10);')).toEqual([]);
  });
});
