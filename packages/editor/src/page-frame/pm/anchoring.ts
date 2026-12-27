import { Plugin, PluginKey } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';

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
