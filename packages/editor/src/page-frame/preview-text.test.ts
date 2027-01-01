import { describe, expect, it } from 'vitest';
import { testDocument } from '../test/canvas-document';
import { addMarkdownPage } from './markdown/import';
import { extractCanvasPreviewText } from './preview-text';

async function createNoteUpdate(markdown: string): Promise<Uint8Array> {
  const document = testDocument();
  await addMarkdownPage(document, markdown);
  return document.encode();
}

describe('extractCanvasPreviewText', () => {
  it('extracts page-frame text from a stored canvas update', async () => {
    const update = await createNoteUpdate('# Research\n\nA short body.');

    expect(await extractCanvasPreviewText(update)).toBe(
      'Research\nA short body.',
    );
  });

  it('returns an empty string for empty bytes', async () => {
    expect(await extractCanvasPreviewText(new Uint8Array())).toBe('');
  });
});
