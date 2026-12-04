// Hidden/look-alike character warnings (CLAUDE.md §6, "Trojan Source"): visible, never silent.
// Detection itself lives in @makepretty/core (pure text scan, reusable by a future CLI or the
// step-4 "fix" button); this module only turns matches into CM6 decorations and a tooltip.
import { RangeSetBuilder, StateField, type Extension } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, hoverTooltip } from '@codemirror/view';
import { findHiddenChars, type HiddenCharMatch } from '@makepretty/core';

interface HiddenCharState {
  readonly matches: readonly HiddenCharMatch[];
  readonly decorations: DecorationSet;
}

function describe(match: HiddenCharMatch): string {
  const codePointHex = match.codePoint.toString(16).toUpperCase().padStart(4, '0');
  return `${match.label} (U+${codePointHex})`;
}

/**
 * Exported only so a test can prove the fallback below: if a future `findHiddenChars` regression
 * ever returned overlapping/out-of-order matches, `RangeSetBuilder.add` would throw — this must
 * degrade to no decorations rather than crash the editor, matching core's own "never throws"
 * ethos at the UI boundary.
 */
export function build(doc: string): HiddenCharState {
  try {
    const matches = findHiddenChars(doc);
    const builder = new RangeSetBuilder<Decoration>();
    for (const match of matches) {
      const label = describe(match);
      builder.add(
        match.start,
        match.end,
        Decoration.mark({
          class: 'cm-hidden-char',
          // `title` gives a mouse tooltip and an accessible description; `aria-label` replaces
          // what a screen reader would otherwise announce for an invisible character with the
          // warning — never changes the actual text content, only how assistive tech describes
          // this span.
          attributes: { title: label, 'aria-label': label },
        }),
      );
    }
    return { matches, decorations: builder.finish() };
  } catch (err) {
    // TODO(playbook 4.6): once the "Copy diagnostics" error boundary exists, route this there
    // too. Never log doc/match text here — only the error — per CLAUDE.md's no-query-text rule.
    console.error('[makepretty] hidden-character scan failed', err);
    return { matches: [], decorations: Decoration.none };
  }
}

const hiddenCharField = StateField.define<HiddenCharState>({
  create(state) {
    return build(state.doc.toString());
  },
  update(value, tr) {
    return tr.docChanged ? build(tr.state.doc.toString()) : value;
  },
  provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
});

const hiddenCharTooltip = hoverTooltip((view, pos) => {
  const { matches } = view.state.field(hiddenCharField);
  const match = matches.find((m) => pos >= m.start && pos < m.end);
  if (!match) return null;
  return {
    pos: match.start,
    end: match.end,
    above: true,
    create() {
      const dom = document.createElement('div');
      dom.className = 'cm-hidden-char-tooltip';
      dom.textContent = describe(match);
      return { dom };
    },
  };
});

export function hiddenCharWarnings(): Extension {
  return [hiddenCharField, hiddenCharTooltip];
}
