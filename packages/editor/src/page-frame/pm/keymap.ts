import {
  chainCommands,
  deleteSelection,
  exitCode,
  joinBackward,
  joinForward,
  liftEmptyBlock,
  newlineInCode,
  selectNodeBackward,
  selectNodeForward,
  splitBlockAs,
  toggleMark,
} from 'prosemirror-commands';
import { undoInputRule } from 'prosemirror-inputrules';
import { keymap } from 'prosemirror-keymap';
import type {
  MarkType,
  Node as PMNode,
  ResolvedPos,
  Schema,
} from 'prosemirror-model';
import {
  AllSelection,
  type Command,
  type EditorState,
  Plugin,
  Selection,
  TextSelection,
  type Transaction,
} from 'prosemirror-state';
import { goToNextCell } from 'prosemirror-tables';
import type { EditorView } from 'prosemirror-view';
import { isApplePlatform } from '@myelin/shared/os';
import { type Action, comboToPMKey, registry } from '../../keybinds';
import { enterFenceShortcut } from './code-block/shortcuts';
import { exitFigureCaption, removeFigureAtCaptionStart } from './figure/plugin';
import { withLineSpacing } from './line-spacing';
import { expandMarkdownLinkCommand } from './markdown/links';
import {
  buildTextOffsetMap,
  type TextOffsetMap,
} from './markdown/text-offset-map';
import { selectAllInMath } from './math/shortcuts';
import { isExternal, redo, undo } from './page-source';
import { schema } from './schema';
import { exitTableOnLastRow, goToNextTableRow } from './table/commands';

const EDITOR_MARK_ACTIONS: Record<string, { type: MarkType }> = {
  'editor:bold': { type: schema.marks.bold },
  'editor:italic': { type: schema.marks.italic },
  'editor:underline': { type: schema.marks.underline },
  'editor:strikethrough': { type: schema.marks.strikethrough },
  'editor:code': { type: schema.marks.code },
};

const splitFlatListItem: Command = (state, dispatch) => {
  const { $cursor } = state.selection as {
    $cursor?: ResolvedPos;
  };
  if (!$cursor) {
    return false;
  }
  const node = $cursor.parent;
  if (
    node.type !== schema.nodes.bulletListItem &&
    node.type !== schema.nodes.orderedListItem &&
    node.type !== schema.nodes.checkListItem
  ) {
    return false;
  }
  if (node.content.size === 0) {
    if (dispatch) {
      const tr = state.tr.setBlockType(
        $cursor.before(),
        $cursor.after(),
        schema.nodes.paragraph,
        withLineSpacing(node, schema.nodes.paragraph),
      );
      dispatch(tr);
    }
    return true;
  }
  if (dispatch) {
    const indent = node.attrs.indent as number;
    const attrs =
      node.type === schema.nodes.orderedListItem
        ? { order: (node.attrs.order as number) + 1, indent }
        : node.type === schema.nodes.checkListItem
          ? { checked: false, indent }
          : { indent };
    const tr = state.tr.split($cursor.pos, 1, [
      { type: node.type, attrs: withLineSpacing(node, node.type, attrs) },
    ]);
    dispatch(tr);
  }
  return true;
};

function shouldAddCalloutCaretAnchor($cursor: ResolvedPos): boolean {
  const trailingText = $cursor.parent.textBetween(
    $cursor.parentOffset,
    $cursor.parent.content.size,
    '\n',
    '\n',
  );
  const lineBreakIndex = trailingText.indexOf('\n');
  const restOfLine =
    lineBreakIndex === -1
      ? trailingText
      : trailingText.slice(0, lineBreakIndex);
  return /^[ \t]*$/.test(restOfLine);
}

function isCalloutBlockquote(node: PMNode): boolean {
  return (
    node.type === schema.nodes.blockquote && node.attrs.calloutType !== null
  );
}

export const insertNewlineInCallout: Command = (state, dispatch) => {
  const { $cursor } = state.selection as {
    $cursor?: ResolvedPos;
  };
  if (!$cursor) {
    return false;
  }

  const node = $cursor.parent;
  if (!isCalloutBlockquote(node)) {
    return false;
  }

  // Enter on a blank last line leaves the callout, like Obsidian.
  const map = buildTextOffsetMap(node, $cursor.before());
  const offset = textOffsetAtPos(map, $cursor.pos);
  if (offset !== null) {
    const lineStart = map.text.lastIndexOf('\n', offset - 1) + 1;
    const lineEnd = lineEndAfter(map.text, offset);
    if (
      lineStart > 0 &&
      lineEnd === map.text.length &&
      /^[ \t]*$/.test(map.text.slice(lineStart, lineEnd))
    ) {
      if (dispatch) {
        const tr = state.tr.delete(
          map.posAt[lineStart - 1],
          map.posAt[lineEnd],
        );
        const after = tr.mapping.map($cursor.after());
        tr.insert(after, schema.nodes.paragraph.create());
        tr.setSelection(TextSelection.create(tr.doc, after + 1));
        dispatch(tr.scrollIntoView());
      }
      return true;
    }
  }

  if (dispatch) {
    const text = shouldAddCalloutCaretAnchor($cursor) ? '\n ' : '\n';
    // Unmarked, so a new line under the bold title doesn't continue in bold.
    const tr = state.tr.replaceSelectionWith(schema.text(text), false);
    if (text.endsWith(' ')) {
      tr.setSelection(Selection.near(tr.doc.resolve(tr.selection.from - 1)));
    }
    dispatch(tr.scrollIntoView());
  }
  return true;
};

function textOffsetAtPos(map: TextOffsetMap, pos: number): number | null {
  const offset = map.posAt.indexOf(pos);
  return offset === -1 ? null : offset;
}

function lineEndAfter(text: string, offset: number): number {
  const lineEnd = text.indexOf('\n', offset);
  return lineEnd === -1 ? text.length : lineEnd;
}

function deleteCalloutRange(
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
  view: EditorView | undefined,
  from: number,
  to: number,
): void {
  if (!dispatch) {
    return;
  }

  const tr = state.tr.delete(from, to);
  const selectionPos = Math.min(from, tr.doc.content.size);
  dispatch(
    tr
      .setSelection(TextSelection.create(tr.doc, selectionPos))
      .scrollIntoView(),
  );
  setDomTextSelection(view, selectionPos, -1);
}

// After inserting a `\n` + trailing-space caret anchor in a callout, PM's selection sync can
// resolve the cursor onto the end of the previous DOM text node (across the `<br>` from
// `linebreakReplacement`) instead of the start of the new line.
function setDomTextSelection(
  view: EditorView | undefined,
  pos: number,
  side: -1 | 1,
): void {
  if (!view) {
    return;
  }

  const { node, offset } = view.domAtPos(pos, side);
  if (node.nodeType !== 3) {
    return;
  }

  const doc = view.dom.ownerDocument;
  const selection = doc.getSelection();
  if (!selection) {
    return;
  }

  const range = doc.createRange();
  range.setStart(node, Math.min(offset, node.textContent?.length ?? 0));
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

export const deleteBackwardInCallout: Command = (state, dispatch, view) => {
  const { $cursor } = state.selection as {
    $cursor?: ResolvedPos;
  };
  if (!$cursor || !isCalloutBlockquote($cursor.parent)) {
    return false;
  }

  const map = buildTextOffsetMap($cursor.parent, $cursor.before());
  const offset = textOffsetAtPos(map, $cursor.pos);
  if (offset === null || offset === 0) {
    return false;
  }

  const lineStart = map.text.lastIndexOf('\n', offset - 1) + 1;
  const lineEnd = lineEndAfter(map.text, offset);
  const previousChar = map.text[offset - 1];
  const remainingLine =
    map.text.slice(lineStart, offset - 1) + map.text.slice(offset, lineEnd);
  const isBlankLine = /^[ \t]*$/.test(remainingLine);

  if ((previousChar === '\n' || /^[ \t]$/.test(previousChar)) && isBlankLine) {
    const fromOffset = previousChar === '\n' ? offset - 1 : lineStart - 1;
    if (fromOffset >= 0) {
      deleteCalloutRange(
        state,
        dispatch,
        view,
        map.posAt[fromOffset],
        map.posAt[lineEnd],
      );
      return true;
    }
  }

  if (!dispatch) {
    return true;
  }

  const from = map.posAt[offset - 1];
  const to = map.posAt[offset];
  if (isBlankLine) {
    const tr = state.tr;
    const replaceFrom = lineStart > 0 ? map.posAt[lineStart - 1] : from;
    const replaceTo = lineStart > 0 ? map.posAt[lineEnd] : to;
    const text = lineStart > 0 ? '\n ' : ' ';
    const selectionPos = replaceFrom + text.length - 1;

    tr.delete(replaceFrom, replaceTo);
    tr.insert(replaceFrom, schema.text(text));
    tr.setSelection(TextSelection.create(tr.doc, selectionPos));
    dispatch(tr.scrollIntoView());
    setDomTextSelection(view, selectionPos, 1);
  } else {
    const tr = state.tr.delete(from, to);
    tr.setSelection(TextSelection.create(tr.doc, from));
    dispatch(tr.scrollIntoView());
    setDomTextSelection(view, from, offset - 1 === lineStart ? 1 : -1);
  }
  return true;
};

interface DeleteRange {
  from: number;
  to: number;
}

// The anchor is the only trailing whitespace that sits right after the caret; a space the
// user typed at line end has the caret after it and must survive.
function collectCalloutCaretAnchorDeletes(
  node: PMNode,
  pos: number,
  head: number,
): DeleteRange[] {
  if (!isCalloutBlockquote(node)) {
    return [];
  }

  const { posAt, text } = buildTextOffsetMap(node, pos);

  const deletes: DeleteRange[] = [];
  let lineStart = 0;
  for (let i = 0; i <= text.length; i++) {
    if (i < text.length && text[i] !== '\n') {
      continue;
    }

    let trailingStart = i;
    while (trailingStart > lineStart && /[ \t]/.test(text[trailingStart - 1])) {
      trailingStart--;
    }
    if (
      trailingStart < i &&
      posAt[trailingStart] === head &&
      /\S/.test(text.slice(lineStart, trailingStart))
    ) {
      deletes.push({ from: posAt[trailingStart], to: posAt[i] });
    }

    lineStart = i + 1;
  }

  return deletes;
}

export function calloutCaretAnchorCleanupPlugin(): Plugin {
  return new Plugin({
    appendTransaction(transactions, _oldState, newState) {
      if (!transactions.some((tr) => tr.docChanged && !isExternal(tr))) {
        return null;
      }

      const deletes: DeleteRange[] = [];
      newState.doc.descendants((node, pos) => {
        deletes.push(
          ...collectCalloutCaretAnchorDeletes(
            node,
            pos,
            newState.selection.head,
          ),
        );
        return true;
      });
      if (deletes.length === 0) {
        return null;
      }

      const tr = newState.tr;
      for (const range of deletes.sort((a, b) => b.from - a.from)) {
        tr.delete(range.from, range.to);
      }
      return tr;
    },
  });
}

const MAX_INDENT = 4;

const indentListItem: Command = (state, dispatch) => {
  const { $cursor } = state.selection as {
    $cursor?: ResolvedPos;
  };
  if (!$cursor) {
    return false;
  }
  const node = $cursor.parent;
  if (
    node.type !== schema.nodes.bulletListItem &&
    node.type !== schema.nodes.orderedListItem &&
    node.type !== schema.nodes.checkListItem
  ) {
    return false;
  }
  const indent = (node.attrs.indent as number) || 0;
  if (indent >= MAX_INDENT) {
    return true;
  }
  if (dispatch) {
    const pos = $cursor.before();
    dispatch(
      state.tr.setNodeMarkup(pos, undefined, {
        ...node.attrs,
        indent: indent + 1,
      }),
    );
  }
  return true;
};

const dedentListItem: Command = (state, dispatch) => {
  const { $cursor } = state.selection as {
    $cursor?: ResolvedPos;
  };
  if (!$cursor) {
    return false;
  }
  const node = $cursor.parent;
  if (
    node.type !== schema.nodes.bulletListItem &&
    node.type !== schema.nodes.orderedListItem &&
    node.type !== schema.nodes.checkListItem
  ) {
    return false;
  }
  const indent = (node.attrs.indent as number) || 0;
  if (indent <= 0) {
    return false;
  }
  if (dispatch) {
    const pos = $cursor.before();
    dispatch(
      state.tr.setNodeMarkup(pos, undefined, {
        ...node.attrs,
        indent: indent - 1,
      }),
    );
  }
  return true;
};

const clearBlockFormatting: Command = (state, dispatch) => {
  const { $cursor } = state.selection as {
    $cursor?: ResolvedPos;
  };
  if (!$cursor || $cursor.parentOffset > 0) {
    return false;
  }
  const node = $cursor.parent;
  if (node.type === schema.nodes.paragraph || !node.isTextblock) {
    return false;
  }
  if (dispatch) {
    const tr = state.tr;
    tr.setBlockType(
      $cursor.before(),
      $cursor.after(),
      schema.nodes.paragraph,
      withLineSpacing(node, schema.nodes.paragraph),
    );
    dispatch(tr);
  }
  return true;
};

// splitBlock starts the block after an end-of-line split with default attrs, dropping the override.
const splitBlockKeepingSpacing = splitBlockAs((node, atEnd) =>
  atEnd && node.attrs.lineSpacing
    ? {
        type: schema.nodes.paragraph,
        attrs: { lineSpacing: node.attrs.lineSpacing },
      }
    : null,
);

const selectAllPageFrame: Command = (state, dispatch) => {
  dispatch?.(state.tr.setSelection(new AllSelection(state.doc)));
  return true;
};

export function buildKeymap(s: Schema) {
  const mod = isApplePlatform ? 'Mod' : 'Ctrl';

  const markBindings: Record<string, Command> = {};
  for (const [action, entry] of Object.entries(EDITOR_MARK_ACTIONS)) {
    const combo = registry.getCombo(action as Action);
    if (combo) {
      markBindings[comboToPMKey(combo)] = toggleMark(entry.type);
    }
  }

  return keymap({
    ...markBindings,

    [`${mod}-z`]: undo,
    [`${mod}-shift-z`]: redo,
    ...(isApplePlatform ? {} : { [`${mod}-y`]: redo }),
    [`${mod}-a`]: chainCommands(selectAllInMath, selectAllPageFrame),

    Enter: chainCommands(
      exitFigureCaption,
      enterFenceShortcut,
      newlineInCode,
      goToNextTableRow,
      splitFlatListItem,
      insertNewlineInCallout,
      liftEmptyBlock,
      splitBlockKeepingSpacing,
    ),
    Backspace: chainCommands(
      removeFigureAtCaptionStart,
      deleteSelection,
      undoInputRule,
      clearBlockFormatting,
      expandMarkdownLinkCommand,
      deleteBackwardInCallout,
      joinBackward,
      selectNodeBackward,
    ),
    Delete: chainCommands(deleteSelection, joinForward, selectNodeForward),
    Tab: chainCommands(goToNextCell(1), indentListItem),
    'Shift-Tab': chainCommands(goToNextCell(-1), dedentListItem),
    [`${mod}-Enter`]: exitTableOnLastRow,
    'Shift-Enter': exitCode,
    ArrowLeft: arrowHandler('left', s),
    ArrowRight: arrowHandler('right', s),
    ArrowUp: arrowHandler('up', s),
    ArrowDown: arrowHandler('down', s),
  });
}

function arrowHandler(
  dir: 'left' | 'right' | 'up' | 'down',
  schema: Schema,
): Command {
  return (state, dispatch, view) => {
    if (!view || !state.selection.empty || !view.endOfTextblock(dir)) {
      return false;
    }

    const side = dir === 'left' || dir === 'up' ? -1 : 1;
    const { $head } = state.selection;
    const nextSelection = Selection.near(
      state.doc.resolve(side > 0 ? $head.after() : $head.before()),
      side,
    );
    const nextParentType = nextSelection.$head.parent.type;
    if (
      nextParentType !== schema.nodes.codeBlock &&
      nextParentType !== schema.nodes.mathBlock
    ) {
      return false;
    }

    dispatch?.(state.tr.setSelection(nextSelection));
    return true;
  };
}
