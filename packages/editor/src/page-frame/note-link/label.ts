import {
  splitNoteLinkPath,
  splitNoteLinkTargetFrame,
  unescapeNoteLinkSegment,
} from '../../note/link-syntax';

/**
 * The visible text of a note link: an Obsidian `|alias` when there is one, else its unescaped path
 * and the frame after a `›`.
 */
export function noteLinkLabel(title: string): string {
  const aliasAt = title.lastIndexOf('|');
  if (aliasAt !== -1 && title.slice(aliasAt + 1).trim()) {
    return title.slice(aliasAt + 1).trim();
  }
  const { noteTarget, frame } = splitNoteLinkTargetFrame(title);
  const path = splitNoteLinkPath(noteTarget)
    .map(unescapeNoteLinkSegment)
    .join('/');
  return frame === null ? path : `${path} › ${unescapeNoteLinkSegment(frame)}`;
}
