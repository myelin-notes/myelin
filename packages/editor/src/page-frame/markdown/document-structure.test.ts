import type { Node as PMNode } from 'prosemirror-model';
import { describe, expect, it } from 'vitest';
import type { CanvasDocument } from '../../canvas-core/document';
import { ElementType } from '../../elements/element-type';
import { testDocument } from '../../test/canvas-document';
import { schema } from '../pm/schema';
import { addMarkdownPage, rewritePage, writeMarkdownToPage } from './import';
import { parseMarkdownToDoc } from './parser';
import { serializeDocToMarkdown } from './serializer';

describe('document structure markdown', () => {
  it('round-trips a captioned figure, including quotes in the caption', () => {
    const markdown =
      '![plot](/My Pics/fig 1.png "Yield of \\"A\\" over time")\n';

    const doc = parseMarkdownToDoc(markdown, schema);

    expect(doc.child(0).type.name).toBe('figure');
    expect(doc.child(0).attrs.src).toBe('/My Pics/fig 1.png');
    expect(doc.child(0).textContent).toBe('Yield of "A" over time');
    expect(serializeDocToMarkdown(doc)).toBe(markdown);
  });

  it('keeps a figure whose caption holds a line break', () => {
    const doc = schema.node('doc', null, [
      schema.node('figure', { src: '/a.png' }, [
        schema.text('Line one'),
        schema.node('hardBreak'),
        schema.text('line two'),
      ]),
    ]);

    const reparsed = parseMarkdownToDoc(serializeDocToMarkdown(doc), schema);

    expect(reparsed.childCount).toBe(1);
    expect(reparsed.child(0).type.name).toBe('figure');
  });

  it('round-trips a manual page break', () => {
    const markdown = 'Title\n\n<!-- pagebreak -->\n\nBody\n';

    const doc = parseMarkdownToDoc(markdown, schema);

    expect(doc.child(1).type.name).toBe('pageBreak');
    expect(serializeDocToMarkdown(doc)).toBe(markdown);
  });

  it('leaves an image with surrounding text as paragraph text', () => {
    const doc = parseMarkdownToDoc('see ![a](/b.png) here\n', schema);

    expect(doc.child(0).type.name).toBe('paragraph');
  });
});

describe('writeMarkdownToPage over existing content', () => {
  async function pageOf(document: CanvasDocument, ...blocks: PMNode[]) {
    const page = await addMarkdownPage(document, '');
    rewritePage(document, page, schema.nodes.doc.create(null, blocks));
    return page;
  }

  const paragraph = (text: string) =>
    schema.nodes.paragraph.create(null, schema.text(text));

  function styledPage(document: CanvasDocument) {
    const red = schema.marks.textColor.create({ color: '#ff0000' });
    return pageOf(
      document,
      schema.nodes.paragraph.create(null, schema.text('keep me', [red])),
      schema.nodes.figure.create({ src: '/a.png', width: 0.4 }),
      paragraph('old typo'),
    );
  }

  it('keeps styling on blocks the markdown left unchanged', async () => {
    const document = testDocument();
    const page = await styledPage(document);

    await writeMarkdownToPage(
      document,
      page,
      'keep me\n\n![](/a.png)\n\nfixed typo\n',
    );

    const { doc } = document.page(page);
    expect(doc.child(0).child(0).marks[0].type.name).toBe('textColor');
    expect(doc.child(1).attrs.width).toBeCloseTo(0.4);
    expect(doc.child(2).textContent).toBe('fixed typo');
  });

  it.each([
    [
      'an insertion above and an edit below',
      'first\n\nnew\n\nkept one\n\nlast edited\n',
      2,
    ],
    ['a deletion above and an edit below', 'kept one\n\nlast edited\n', 0],
    [
      'insertions on both sides',
      'first\n\nnew\n\nkept one\n\nnew too\n\nlast\n',
      2,
    ],
  ])('keeps an element anchored to an unchanged block between %s', async (_, markdown, block) => {
    const document = testDocument();
    const page = await pageOf(
      document,
      ...['first', 'kept one', 'last'].map(paragraph),
    );
    const id = crypto.randomUUID();
    document.add(ElementType.LATEX, id, { latex: 'x' });
    document.edit((core) => {
      core.anchorToPage(
        id,
        page,
        JSON.stringify({ node: 1, drop: 0 }),
        0,
        true,
      );
    });
    expect(document.slots(page)[0].node).toBe(1);

    await writeMarkdownToPage(document, page, markdown);

    expect(document.slots(page)[0].node).toBe(block);
    expect(serializeDocToMarkdown(document.page(page).doc)).toBe(markdown);
  });

  it('removes blocks the markdown dropped', async () => {
    const document = testDocument();
    const page = await styledPage(document);

    await writeMarkdownToPage(document, page, 'keep me\n');

    expect(document.page(page).doc.childCount).toBe(1);
  });
});
