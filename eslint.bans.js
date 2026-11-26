// The output-safety bans from CLAUDE.md §6 ("Places text is output"). Kept separate so
// tests/lint-bans.test.mjs can prove every ban actually fires. These rules need no type information.
const htmlSinks =
  'Never insert HTML. Use textContent, DOM methods, or core/escape.ts (CLAUDE.md §6).';

/** @type {import('eslint').Linter.RulesRecord} */
export const banRules = {
  'no-eval': 'error',
  'no-implied-eval': 'error',
  'no-new-func': 'error',
  'no-script-url': 'error',
  'no-restricted-properties': [
    'error',
    { property: 'innerHTML', message: htmlSinks },
    { property: 'outerHTML', message: htmlSinks },
    { property: 'insertAdjacentHTML', message: htmlSinks },
    { object: 'document', property: 'write', message: htmlSinks },
    { object: 'document', property: 'writeln', message: htmlSinks },
  ],
  'no-restricted-syntax': [
    'error',
    {
      selector: "NewExpression[callee.name='Function'], CallExpression[callee.name='Function']",
      message: 'Function constructor is banned (CLAUDE.md §6).',
    },
    {
      selector:
        'CallExpression[callee.name=/^set(Timeout|Interval)$/][arguments.0.type=/^(Literal|TemplateLiteral|BinaryExpression)$/]',
      message: 'String-form setTimeout/setInterval is banned (CLAUDE.md §6). Pass a function.',
    },
  ],
};
