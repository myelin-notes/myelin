import { InputRule, inputRules } from 'prosemirror-inputrules';
import {
  type Command,
  type EditorState,
  type Plugin,
  TextSelection,
  type Transaction,
} from 'prosemirror-state';
import { trackEvent } from '@myelin/shared/analytics';
import { replaceParagraphWithMathBlock } from '../math/shortcuts';

// ``` plus an optional info string: CommonMark forbids backticks in it, so c#, c++ and objective-c
// are all valid. Capture 1 is the language.
const FENCE_RE = /^```([^\s`]*)$/;

function replaceParagraphWithCodeBlock(
  state: EditorState,
  language: string,
): Transaction | null {
  const { $from } = state.selection;
  const codeBlockType = state.schema.nodes.codeBlock;
  if (
    $from.parent.type !== state.schema.nodes.paragraph ||
    !$from
      .node(-1)
      .canReplaceWith($from.index(-1), $from.indexAfter(-1), codeBlockType)
  ) {
    return null;
  }
  const blockPos = $from.before();
  const tr = state.tr.replaceWith(
    blockPos,
    $from.after(),
    codeBlockType.create({ language: language || null }),
  );
  trackEvent('code_block_created', { language: language || 'none' });
  return tr
    .setSelection(TextSelection.create(tr.doc, blockPos + 1))
    .scrollIntoView();
}

/** Typing ```lang and a space turns an otherwise empty paragraph into a code block. */
export function codeFenceInputRules(): Plugin {
  return inputRules({
    rules: [
      new InputRule(/^```([^\s`]*)\s$/, (state, match) =>
        state.selection.$from.parent.textContent === match[0].slice(0, -1)
          ? replaceParagraphWithCodeBlock(state, match[1])
          : null,
      ),
    ],
  });
}

/** Enter after ```lang (or `$$`) on its own line opens a code (or math) block. */
export const enterFenceShortcut: Command = (state, dispatch) => {
  const { $cursor } = state.selection as TextSelection;
  if (!$cursor || $cursor.parentOffset !== $cursor.parent.content.size) {
    return false;
  }
  const text = $cursor.parent.textContent;
  const fence = text.match(FENCE_RE);
  const tr = fence
    ? replaceParagraphWithCodeBlock(state, fence[1])
    : text === '$$'
      ? replaceParagraphWithMathBlock(state, '')
      : null;
  if (!tr) {
    return false;
  }
  dispatch?.(tr);
  return true;
};
