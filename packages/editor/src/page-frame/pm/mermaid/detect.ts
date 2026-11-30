import type { Node as PMNode } from 'prosemirror-model';

/**
 * True for a code block whose language is mermaid. Such blocks render as diagrams via
 * MermaidBlockNodeView instead of the plain code editor; the node-view factory and both views'
 * update() consult this to pick (and rebuild to) the right view class.
 */
export function isMermaidBlock(node: PMNode): boolean {
  return (
    node.type.name === 'codeBlock' &&
    typeof node.attrs.language === 'string' &&
    node.attrs.language.toLowerCase() === 'mermaid'
  );
}
