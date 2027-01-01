import { readCanvas } from '../canvas-core/read';
import { ElementType } from '../elements/element-type';

const MAX_PREVIEW_LENGTH = 360;

function normalizePreviewText(text: string): string {
  return text
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function truncatePreviewText(text: string): string {
  if (text.length <= MAX_PREVIEW_LENGTH) {
    return text;
  }

  const truncated = text.slice(0, MAX_PREVIEW_LENGTH - 3).trimEnd();
  const wordBoundary = truncated.lastIndexOf(' ');
  if (wordBoundary > MAX_PREVIEW_LENGTH * 0.7) {
    return `${truncated.slice(0, wordBoundary).trimEnd()}...`;
  }
  return `${truncated}...`;
}

export async function extractCanvasPreviewText(
  bytes: Uint8Array | null,
): Promise<string> {
  const texts = await readCanvas(bytes, (document) =>
    document.elements
      .filter((element) => element.type === ElementType.PAGE_FRAME)
      .map(({ id }) => {
        const { doc } = document.page(id);
        return normalizePreviewText(
          doc.textBetween(0, doc.content.size, '\n', ' '),
        );
      })
      .filter(Boolean),
  );
  return truncatePreviewText((texts ?? []).join('\n\n'));
}
