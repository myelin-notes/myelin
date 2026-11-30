import type { Node as PMNode } from 'prosemirror-model';
import { describe, expect, it } from 'vitest';
import { schema } from '../pm/schema';
import { parseMarkdownToDoc } from './parser';
import { serializeDocToMarkdown } from './serializer';

function math(latex: string): PMNode {
  return schema.nodes.mathInline.create(null, schema.text(latex));
}

function cellFormulas(doc: PMNode): string[] {
  const formulas: string[] = [];
  doc.descendants((node) => {
    if (node.type.name === 'mathInline') {
      formulas.push(node.textContent);
    }
  });
  return formulas;
}

function tableDoc(cellContent: string | PMNode): PMNode {
  return schema.nodes.doc.create(null, [
    schema.nodes.table.create(null, [
      schema.nodes.table_row.create(null, [
        schema.nodes.table_header.create(
          null,
          schema.nodes.paragraph.create(null, schema.text('h1')),
        ),
        schema.nodes.table_header.create(
          null,
          schema.nodes.paragraph.create(null, schema.text('h2')),
        ),
      ]),
      schema.nodes.table_row.create(null, [
        schema.nodes.table_cell.create(
          null,
          schema.nodes.paragraph.create(
            null,
            typeof cellContent === 'string'
              ? schema.text(cellContent)
              : cellContent,
          ),
        ),
        schema.nodes.table_cell.create(
          null,
          schema.nodes.paragraph.create(null, schema.text('z')),
        ),
      ]),
    ]),
  ]);
}

describe('markdown table inline-math serialization', () => {
  it('does not double-escape LaTeX backslashes in a table cell', () => {
    const md = serializeDocToMarkdown(tableDoc(math('e^{i\\pi}')));
    // The backslash must stay single — `\\pi` would corrupt the formula.
    expect(md).toContain('$e^{i\\pi}$');
    expect(md).not.toContain('\\\\pi');
  });

  it('escapes a pipe inside cell math so the row does not split', () => {
    const md = serializeDocToMarkdown(tableDoc(math('a|b')));
    // Pipe is escaped so re-parse keeps it inside the cell.
    expect(md).toContain('$a\\|b$');
    // Cell content stays in a single body row (header + divider + 1 body row).
    expect(md.trim().split('\n')).toHaveLength(3);

    // Round-trip: the escaped `\|` survives back into the formula as a literal `|`.
    expect(cellFormulas(parseMarkdownToDoc(md, schema))).toEqual(['a|b']);
  });

  it('escapes pipes in plain cell text without doubling backslashes', () => {
    // serializeInline already escaped the `*`; the cell path must only add the
    // pipe escape, not re-run markdown escaping (which would grow `\*`).
    const md = serializeDocToMarkdown(tableDoc('x * y | z'));
    expect(md).toContain('x \\* y \\| z');
    expect(md).not.toContain('\\\\');
  });

  it('round-trips cell math with its LaTeX backslashes intact', () => {
    const once = serializeDocToMarkdown(tableDoc(math('e^{i\\pi}')));
    expect(once).toContain('$e^{i\\pi}$');

    // `splitTableRow` only unescapes `\|`; other `\X` sequences (LaTeX backslashes) pass through to
    // parseInline, so re-parsing preserves the formula and the round-trip is stable.
    const reparsed = parseMarkdownToDoc(once, schema);
    expect(cellFormulas(reparsed)).toEqual(['e^{i\\pi}']);
    expect(serializeDocToMarkdown(reparsed)).toBe(once);
  });

  it('keeps an escaped backslash before a cell boundary as a unit', () => {
    // Doc cell text `a\` serializes as `a\\`; on re-parse `\\` must be consumed as one escape so the
    // following `|` still splits the row instead of reading as an escaped pipe.
    const once = serializeDocToMarkdown(tableDoc('a\\'));
    const reparsed = parseMarkdownToDoc(once, schema);
    const cells: string[] = [];
    reparsed.descendants((node) => {
      if (node.type.name === 'table_cell') {
        cells.push(node.textContent);
      }
      return true;
    });
    expect(cells).toEqual(['a\\', 'z']);
    expect(serializeDocToMarkdown(reparsed)).toBe(once);
  });
});
