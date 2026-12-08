// THE ONLY HTML/XML escaping module (CLAUDE.md §6 "Places text is output"). Anything that turns
// user text into markup goes through here, so there is one place to review and test.

const ENTITIES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/**
 * Escapes `& < > " '` so the result is safe as HTML/XML text content AND inside a quoted
 * attribute value. One pass over the string: linear time, no regex, never throws. Every other
 * character (including control and hidden characters) is kept as is: escaping never changes what
 * the text says, only how it is spelled in markup.
 */
export function escapeHtml(text: string): string {
  let out = '';
  let last = 0;
  for (let i = 0; i < text.length; i++) {
    const entity = ENTITIES[text[i]!];
    if (entity === undefined) continue;
    out += text.slice(last, i) + entity;
    last = i + 1;
  }
  return last === 0 ? text : out + text.slice(last);
}
