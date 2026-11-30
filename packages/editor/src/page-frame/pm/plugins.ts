import type { Schema } from 'prosemirror-model';
import type { Plugin } from 'prosemirror-state';
import { Plugin as ProseMirrorPlugin } from 'prosemirror-state';
import { tableEditing } from 'prosemirror-tables';
import { ySyncPlugin, yUndoPlugin } from 'y-prosemirror';
import type * as Y from 'yjs';
import { anchorGapsPlugin } from './anchoring';
import { codeFenceInputRules } from './code-block/shortcuts';
import { figureMarkdownPlugin } from './figure/plugin';
import { buildKeymap, calloutCaretAnchorCleanupPlugin } from './keymap';
import { inlineMarkInputRules } from './markdown/inline-marks';
import { linkMarkdownPlugin } from './markdown/links';
import {
  noteLinkInputRules,
  noteLinkPlugin,
  type ResolveNoteLink,
} from './markdown/note-links';
import { markdownPastePlugin } from './markdown/paste';
import { prefixMarkdownInputRules } from './markdown/prefix-rules';
import { mathPreviewPlugin } from './math/plugin';
import { mathInputRules } from './math/shortcuts';
import { mermaidPreviewPlugin } from './mermaid/plugin';
import type { PageGeometry } from './pagination/core';
import { paginationPlugin } from './pagination/plugin';
import { schema } from './schema';
import { searchHighlightPlugin } from './search-highlight';
import { selectionHighlightPlugin } from './selection-highlight';
import { wordSelectionDragPlugin } from './word-selection-drag';

function checkListPlugin(schema: Schema): Plugin {
  return new ProseMirrorPlugin({
    props: {
      handleDOMEvents: {
        click(view, event) {
          const target = event.target;
          if (
            !(target instanceof HTMLInputElement) ||
            target.getAttribute('data-check-list-marker') !== 'true'
          ) {
            return false;
          }

          const item = target.closest('.check-list-item');
          if (!item || !view.dom.contains(item)) {
            return false;
          }

          const pos = view.posAtDOM(item, 0);
          let nodePos = pos;
          let checkNode = view.state.doc.nodeAt(nodePos);
          if (checkNode?.type !== schema.nodes.checkListItem) {
            nodePos = pos - 1;
            checkNode = nodePos >= 0 ? view.state.doc.nodeAt(nodePos) : null;
          }
          if (checkNode?.type !== schema.nodes.checkListItem) {
            return false;
          }

          event.preventDefault();
          if (!view.editable) {
            return true;
          }

          view.dispatch(
            view.state.tr.setNodeMarkup(nodePos, undefined, {
              ...checkNode.attrs,
              checked: checkNode.attrs.checked !== true,
            }),
          );
          return true;
        },
      },
    },
  });
}

export function buildPlugins(
  yXmlFragment: Y.XmlFragment,
  onLayout?: (pageCount: number, contentHeight: number | null) => void,
  resolveNoteLink?: ResolveNoteLink,
  getGeometry?: () => PageGeometry,
): Plugin[] {
  const plugins: Plugin[] = [
    ySyncPlugin(yXmlFragment),
    yUndoPlugin(),
    prefixMarkdownInputRules(schema),
    inlineMarkInputRules(schema),
    codeFenceInputRules(),
    mathInputRules(schema),
    noteLinkInputRules(schema),
    noteLinkPlugin(schema, resolveNoteLink),
    figureMarkdownPlugin(schema),
    linkMarkdownPlugin(schema),
    markdownPastePlugin(),
    mathPreviewPlugin(),
    mermaidPreviewPlugin(),
    checkListPlugin(schema),
    calloutCaretAnchorCleanupPlugin(),
    buildKeymap(schema),
    anchorGapsPlugin(),
    paginationPlugin(onLayout, getGeometry),
    selectionHighlightPlugin(),
    searchHighlightPlugin(),
    wordSelectionDragPlugin(),
    tableEditing(),
  ];
  return plugins;
}
