// Hidden/look-alike character warnings (CLAUDE.md §6, "Trojan Source"): visible, never silent.
// Detection itself lives in @makepretty/core (pure text scan, reusable by a future CLI or the
// step-4 "fix" button); this module only turns matches into CM6 decorations and a tooltip.
// Invisible characters (zero-width, bidi controls) get an extra class: styles.css gives them a
// visible box through a pseudo-element (not part of the text) and isolates their bidi effect, so a
// direction override can't reorder the text around it. The same tooltip opens on hover and when the
// cursor sits next to a mark, so keyboard users reach it too.
import { RangeSetBuilder, StateField, type EditorState, type Extension } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  hoverTooltip,
  showTooltip,
  type Tooltip,
} from '@codemirror/view';
import { findHiddenChars, isInvisible, type HiddenCharMatch } from '@makepretty/core';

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
          class: isInvisible(match.codePoint)
            ? 'cm-hidden-char cm-hidden-char-invisible'
            : 'cm-hidden-char',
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

function tooltipFor(match: HiddenCharMatch): Tooltip {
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
}

const hiddenCharHover = hoverTooltip((view, pos) => {
  const { matches } = view.state.field(hiddenCharField);
  const match = matches.find((m) => pos >= m.start && pos < m.end);
  return match ? tooltipFor(match) : null;
});

/**
 * The flagged character next to an empty cursor: the one just after it, else the one just before.
 * Matches are sorted, so a binary search keeps this cheap on a 1 MB document full of them.
 */
export function matchAtCursor(state: EditorState): HiddenCharMatch | undefined {
  const sel = state.selection.main;
  if (!sel.empty) return undefined;
  const { matches } = state.field(hiddenCharField);
  let lo = 0;
  let hi = matches.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((matches[mid]?.end ?? 0) < sel.head) lo = mid + 1;
    else hi = mid;
  }
  // `first` is the first match ending at or after the cursor: it either ends at the cursor (the
  // character before it, so the one after is the next match) or is the character after it.
  const first = matches[lo];
  const after = first?.end === sel.head ? matches[lo + 1] : first;
  if (after?.start === sel.head) return after;
  return first?.end === sel.head ? first : undefined;
}

const hiddenCharAtCursor = showTooltip.compute([hiddenCharField, 'selection'], (state) => {
  const match = matchAtCursor(state);
  return match ? tooltipFor(match) : null;
});

export function hiddenCharWarnings(): Extension {
  return [hiddenCharField, hiddenCharHover, hiddenCharAtCursor];
}
