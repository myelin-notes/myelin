import type { Node as PMNode } from 'prosemirror-model';
import { describe, expect, it } from 'vitest';
import { schema } from '../schema';
import { blockRunLanguage, collectRunSource } from './concat';

function codeBlock(language: string | null, text: string): PMNode {
  return schema.node(
    'codeBlock',
    { language },
    text ? schema.text(text) : undefined,
  );
}

function paragraph(text: string): PMNode {
  return schema.node('paragraph', null, text ? schema.text(text) : undefined);
}

function docOf(...nodes: PMNode[]): PMNode {
  return schema.node('doc', null, nodes);
}

function codeBlockPositions(doc: PMNode): number[] {
  const positions: number[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'codeBlock') {
      positions.push(pos);
      return false;
    }
    return true;
  });
  return positions;
}

describe('blockRunLanguage', () => {
  it('resolves the language attr through aliases', () => {
    expect(blockRunLanguage(codeBlock('py', 'x=1'))).toBe('python');
    expect(blockRunLanguage(codeBlock('JS', 'x=1'))).toBe('javascript');
    expect(blockRunLanguage(codeBlock('c++', 'int main(){}'))).toBe('cpp');
  });

  it('returns null for plain text or an unknown language', () => {
    expect(blockRunLanguage(codeBlock(null, 'x=1'))).toBeNull();
    expect(blockRunLanguage(codeBlock('nim', 'echo 1'))).toBeNull();
  });
});

describe('collectRunSource', () => {
  it('concatenates same-language blocks up to and including the target', () => {
    const doc = docOf(
      codeBlock('python', 'a=1'),
      paragraph('prose'),
      codeBlock('js', 'x=2'),
      codeBlock('python', 'print(a)'),
    );
    const positions = codeBlockPositions(doc);
    const targetPos = positions[2]; // second python block

    expect(collectRunSource(doc, targetPos)).toEqual({
      language: 'python',
      source: 'a=1\nprint(a)',
    });
  });

  it('excludes blocks after the target', () => {
    const doc = docOf(codeBlock('python', 'a=1'), codeBlock('python', 'b=2'));
    const positions = codeBlockPositions(doc);

    expect(collectRunSource(doc, positions[0])).toEqual({
      language: 'python',
      source: 'a=1',
    });
  });

  it('isolates other languages from the run', () => {
    const doc = docOf(codeBlock('python', 'a=1'), codeBlock('js', 'x=2'));
    const positions = codeBlockPositions(doc);

    expect(collectRunSource(doc, positions[1])).toEqual({
      language: 'javascript',
      source: 'x=2',
    });
  });

  it('returns null when the target block is not runnable', () => {
    const doc = docOf(codeBlock(null, 'plain'));
    const positions = codeBlockPositions(doc);

    expect(collectRunSource(doc, positions[0])).toBeNull();
  });
});
