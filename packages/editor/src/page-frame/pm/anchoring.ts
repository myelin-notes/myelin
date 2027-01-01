import { Plugin, PluginKey } from 'prosemirror-state';
import { Mapping } from 'prosemirror-transform';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import { isExternal } from './page-source';

export interface AnchorGap {
  id: string;
  pos: number;
  height: number;
}

export const anchorGapsKey = new PluginKey<readonly AnchorGap[]>(
  'page-frame-anchors',
);

export function setAnchorGaps(
  view: EditorView,
  gaps: readonly AnchorGap[],
): void {
  const previous = anchorGapsKey.getState(view.state) ?? [];
  if (
    previous.length === gaps.length &&
    previous.every(
      (gap, i) =>
        gap.id === gaps[i].id &&
        gap.pos === gaps[i].pos &&
        gap.height === gaps[i].height,
    )
  ) {
    return;
  }
  view.dispatch(
    view.state.tr.setMeta(anchorGapsKey, gaps).setMeta('addToHistory', false),
  );
}

/**
 * A removal from elsewhere can leave a gap as the last thing on a page, with no line to type on below
 * it. Adds one for a click there, so that only the person who wants it writes it. Returns its position.
 */
export function addLineBelowGap(
  view: EditorView,
  clientY: number,
): number | null {
  const { doc, schema, tr } = view.state;
  const gaps = anchorGapsKey.getState(view.state);
  const end = doc.content.size;
  if (
    !gaps?.some((gap) => gap.pos === end) ||
    clientY <= view.dom.getBoundingClientRect().bottom
  ) {
    return null;
  }
  view.dispatch(
    tr
      .insert(end, schema.nodes.paragraph.create())
      // The gaps stay above the new line.
      .setMeta(anchorGapsKey, gaps),
  );
  return end + 1;
}

export function anchorGapsPlugin(): Plugin {
  return new Plugin<readonly AnchorGap[]>({
    key: anchorGapsKey,
    state: {
      init: () => [],
      apply: (tr, previous) =>
        tr.getMeta(anchorGapsKey) ??
        (tr.docChanged
          ? previous.map((gap) => ({
              ...gap,
              pos: tr.mapping.map(gap.pos, 1),
            }))
          : previous),
    },
    // Keeps a line to type on when an edit here removes every block below a gap. Added in the same
    // edit, so core keeps the removed block, emptied: what hangs there stays above it, and two
    // devices doing this don't add two.
    appendTransaction(transactions, old, state) {
      const gaps = anchorGapsKey.getState(old);
      if (
        !gaps?.length ||
        state.doc.childCount >= old.doc.childCount ||
        transactions.some(isExternal)
      ) {
        return null;
      }
      const mapping = new Mapping(
        transactions.flatMap((tr) => tr.mapping.maps),
      );
      const starts: number[] = [];
      old.doc.forEach((_node, start) => {
        starts.push(start);
      });
      const lowest = Math.max(...gaps.map((gap) => gap.pos));
      const below = starts.slice(old.doc.resolve(lowest).index(0));
      return below.length > 0 &&
        below.every((start) => mapping.mapResult(start, 1).deletedAfter)
        ? state.tr
            .insert(
              state.doc.content.size,
              state.schema.nodes.paragraph.create(),
            )
            // The gaps stay above the new line.
            .setMeta(anchorGapsKey, anchorGapsKey.getState(state))
        : null;
    },
    props: {
      decorations(state) {
        return DecorationSet.create(
          state.doc,
          (anchorGapsKey.getState(state) ?? []).map((gap) =>
            Decoration.widget(
              gap.pos,
              () => {
                const dom = document.createElement('span');
                dom.dataset.pageAnchor = gap.id;
                dom.style.cssText = `display:block;height:${gap.height}px;break-inside:avoid;pointer-events:none;user-select:none`;
                dom.contentEditable = 'false';
                return dom;
              },
              {
                side: 0,
                key: `anchor-${gap.id}-${gap.height}`,
                ignoreSelection: true,
              },
            ),
          ),
        );
      },
    },
  });
}
