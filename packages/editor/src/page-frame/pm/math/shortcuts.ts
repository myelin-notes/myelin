import { InputRule, inputRules } from 'prosemirror-inputrules';
import type { Schema } from 'prosemirror-model';
import {
  type Command,
  type EditorState,
  type Plugin,
  TextSelection,
  type Transaction,
} from 'prosemirror-state';

// `$$x$$` as a whole paragraph. At input-rule time the closing `$` isn't in the doc yet.
const SINGLE_LINE_BLOCK_RE = /^\$\$(.+)\$\$$/;

// A closing `$` after a formula that neither starts nor ends with whitespace, so prices like
// "$5 and $6" stay text. The opening `$` must not be escaped or doubled.
const INLINE_MATH_RE = /(^|[^\\$])\$([^\s$](?:[^$\n]*[^\s$\\])?)\$$/;

/** Replaces the paragraph at `$from` with a math block holding `latex`, caret at its end. */
export function replaceParagraphWithMathBlock(
  state: EditorState,
  latex: string,
): Transaction | null {
  const { $from } = state.selection;
  const mathBlockType = state.schema.nodes.mathBlock;
  if (
    $from.parent.type !== state.schema.nodes.paragraph ||
    !$from
      .node(-1)
      .canReplaceWith($from.index(-1), $from.indexAfter(-1), mathBlockType)
  ) {
    return null;
  }
  const blockPos = $from.before();
  const tr = state.tr.replaceWith(
    blockPos,
    $from.after(),
    mathBlockType.create(null, latex ? state.schema.text(latex) : null),
  );
  return tr
    .setSelection(TextSelection.create(tr.doc, blockPos + 1 + latex.length))
    .scrollIntoView();
}

export function mathInputRules(schema: Schema): Plugin {
  return inputRules({
    rules: [
      new InputRule(/^\$\$\s$/, (state) =>
        state.selection.$from.parent.textContent === '$$'
          ? replaceParagraphWithMathBlock(state, '')
          : null,
      ),
      new InputRule(SINGLE_LINE_BLOCK_RE, (state, match) =>
        // The match must be the whole paragraph, or text after the caret would be replaced away.
        state.selection.$from.parent.textContent === match[0].slice(0, -1)
          ? replaceParagraphWithMathBlock(state, match[1])
          : null,
      ),
      new InputRule(INLINE_MATH_RE, (state, match, start, end) => {
        const $start = state.doc.resolve(start);
        if (
          $start.parent.type.spec.code ||
          schema.marks.code.isInSet(state.storedMarks ?? $start.marks())
        ) {
          return null;
        }
        const from = start + match[1].length;
        return state.tr.replaceWith(
          from,
          end,
          schema.nodes.mathInline.create(null, schema.text(match[2])),
        );
      }),
    ],
  });
}

/** Mod-a inside a math node selects its LaTeX rather than the whole page. */
export const selectAllInMath: Command = (state, dispatch) => {
  const { $from, $to } = state.selection;
  const type = $from.parent.type;
  if (
    !$from.sameParent($to) ||
    (type !== state.schema.nodes.mathBlock &&
      type !== state.schema.nodes.mathInline)
  ) {
    return false;
  }
  dispatch?.(
    state.tr.setSelection(
      TextSelection.create(state.doc, $from.start(), $from.end()),
    ),
  );
  return true;
};
