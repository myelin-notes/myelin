import { Fragment, type Node as PMNode } from 'prosemirror-model';
import type { CanvasDocument } from '../../canvas-core';

/** `doc` with every stored file inside it, for a copy that leaves the app. */
export async function withEmbeddedMedia(
  doc: PMNode,
  document: Pick<CanvasDocument, 'mediaDataUrl'>,
): Promise<PMNode> {
  const urls = new Map<string, string | null>();
  doc.descendants(({ attrs }) => {
    if (typeof attrs.src === 'string' && attrs.src.startsWith('blob:')) {
      urls.set(attrs.src, null);
    }
  });
  for (const src of urls.keys()) {
    urls.set(src, await document.mediaDataUrl(src));
  }
  const embed = (node: PMNode): PMNode => {
    if (node.isText) {
      return node;
    }
    const content: PMNode[] = [];
    node.forEach((child) => {
      content.push(embed(child));
    });
    const url = urls.get(node.attrs.src);
    return node.type.create(
      url ? { ...node.attrs, src: url } : node.attrs,
      Fragment.from(content),
      node.marks,
    );
  };
  return urls.size > 0 ? embed(doc) : doc;
}
