import type { Node as PMNode } from 'prosemirror-model';
import { describe, expect, it } from 'vitest';
import { schema } from '../pm/schema';
import { parseMarkdownToDoc } from './parser';
import { serializeDocToMarkdown } from './serializer';

describe('markdown math round-trip', () => {
  it('parses a $$ fenced block into a mathBlock holding just the LaTeX', () => {
    const doc = parseMarkdownToDoc('$$\n\\frac{a}{b}\n$$', schema);
    expect(doc.toJSON()).toEqual({
      type: 'doc',
      content: [
        {
          type: 'mathBlock',
          content: [{ type: 'text', text: '\\frac{a}{b}' }],
        },
      ],
    });
  });

  it('reads single-line block math', () => {
    const doc = parseMarkdownToDoc('$$x^2$$', schema);
    expect(doc.firstChild?.type.name).toBe('mathBlock');
    expect(doc.firstChild?.textContent).toBe('x^2');
  });

  it('closes an unterminated $$ fence at the end of input', () => {
    const doc = parseMarkdownToDoc('$$\nx', schema);
    expect(doc.firstChild?.type.name).toBe('mathBlock');
    expect(doc.firstChild?.textContent).toBe('x');
  });

  it('round-trips multi-line block math', () => {
    const md = '$$\n\\begin{aligned}\na &= b \\\\\n&= c\n\\end{aligned}\n$$';
    const doc = parseMarkdownToDoc(md, schema);
    expect(serializeDocToMarkdown(doc)).toBe(`${md}\n`);
  });

  it('stops a paragraph at a $$ fence line', () => {
    const doc = parseMarkdownToDoc('text\n$$\nx\n$$', schema);
    expect(doc.childCount).toBe(2);
    expect(doc.child(0).type.name).toBe('paragraph');
    expect(doc.child(1).type.name).toBe('mathBlock');
  });

  it('reads inline math into a node and writes it back with its backslashes', () => {
    const md = 'Euler: $e^{i\\pi} = -1$ holds';
    const doc = parseMarkdownToDoc(md, schema);
    const formulas = nodesOfType(doc, 'mathInline');
    expect(formulas.map((node) => node.textContent)).toEqual([
      'e^{i\\pi} = -1',
    ]);
    expect(serializeDocToMarkdown(doc)).toBe(`${md}\n`);
  });

  it('escapes a literal dollar so it never reloads as math', () => {
    const doc = parseMarkdownToDoc('costs $100 and $x^2$ total', schema);
    expect(nodesOfType(doc, 'mathInline')).toHaveLength(1);
    const md = serializeDocToMarkdown(doc);
    expect(md).toBe('costs \\$100 and $x^2$ total\n');
    expect(parseMarkdownToDoc(md, schema).toJSON()).toEqual(doc.toJSON());
  });

  it('gives an inline code span precedence over a math candidate', () => {
    // `$a `b` c$` — the backtick code span wins, so the `$...$` is NOT math.
    const doc = parseMarkdownToDoc('x $a `b` c$ y', schema);
    expect(nodesOfType(doc, 'mathInline')).toHaveLength(0);
    expect(markNames(doc)).toContain('code');
    const md = serializeDocToMarkdown(doc);
    expect(parseMarkdownToDoc(md, schema).toJSON()).toEqual(doc.toJSON());
  });

  it('reads escaped dollars as literal text', () => {
    const doc = parseMarkdownToDoc('\\$a\\$', schema);
    expect(doc.textContent).toBe('$a$');
    expect(nodesOfType(doc, 'mathInline')).toHaveLength(0);
    expect(serializeDocToMarkdown(doc)).toBe('\\$a\\$\n');
  });
});

describe('markdown strikethrough escaping round-trip', () => {
  it('escapes literal ~~ so it does not re-parse as a strikethrough mark', () => {
    // A user typing literal `~~foo~~` (e.g. pasted prose/code) must not turn
    // into a strikethrough on the next import.
    const doc = parseMarkdownToDoc('a \\~\\~foo\\~\\~ b', schema);
    expect(doc.textContent).toBe('a ~~foo~~ b');
    const noStrike = !markNames(doc).includes('strikethrough');
    expect(noStrike).toBe(true);

    const md = serializeDocToMarkdown(doc);
    expect(md).toBe('a \\~\\~foo\\~\\~ b\n');

    // Round-trip stays literal: no strikethrough mark reintroduced.
    const reparsed = parseMarkdownToDoc(md, schema);
    expect(reparsed.textContent).toBe('a ~~foo~~ b');
    expect(markNames(reparsed)).not.toContain('strikethrough');
    expect(serializeDocToMarkdown(reparsed)).toBe(md);
  });

  it('still serializes a real strikethrough mark as ~~...~~', () => {
    const doc = parseMarkdownToDoc('a ~~struck~~ b', schema);
    expect(markNames(doc)).toContain('strikethrough');
    const md = serializeDocToMarkdown(doc);
    expect(md).toBe('a ~~struck~~ b\n');
    // And it round-trips back into a strikethrough mark.
    const reparsed = parseMarkdownToDoc(md, schema);
    expect(markNames(reparsed)).toContain('strikethrough');
    expect(serializeDocToMarkdown(reparsed)).toBe(md);
  });
});

function markNames(doc: PMNode): string[] {
  const names: string[] = [];
  doc.descendants((node) => {
    for (const mark of node.marks) {
      names.push(mark.type.name);
    }
    return true;
  });
  return names;
}

function nodesOfType(doc: PMNode, type: string): PMNode[] {
  const nodes: PMNode[] = [];
  doc.descendants((node) => {
    if (node.type.name === type) {
      nodes.push(node);
    }
  });
  return nodes;
}
