import type { Node as PMNode } from 'prosemirror-model';
import {
  canonicalizeLanguage,
  type RunnableLanguage,
} from '../../../code-runner/contract';

/** The canonical runnable language of a code block, or `null` when it can't run. */
export function blockRunLanguage(node: PMNode): RunnableLanguage | null {
  const language = node.attrs.language;
  return typeof language === 'string' ? canonicalizeLanguage(language) : null;
}

export interface RunSource {
  language: RunnableLanguage;
  source: string;
}

// Org-mode style: concatenates the bodies of every same-language code block up to and including
// the target, in document order. Null when the target isn't a runnable code block.
export function collectRunSource(
  doc: PMNode,
  targetPos: number,
): RunSource | null {
  const target = doc.nodeAt(targetPos);
  if (!target || target.type.name !== 'codeBlock') {
    return null;
  }

  const language = blockRunLanguage(target);
  if (!language) {
    return null;
  }

  const bodies: string[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== 'codeBlock') {
      return true;
    }
    if (pos <= targetPos && blockRunLanguage(node) === language) {
      bodies.push(node.textContent);
    }
    return false;
  });

  return { language, source: bodies.join('\n') };
}
