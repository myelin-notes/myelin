import { ElementType } from '@myelin/editor/elements/element-type';
import type { TextStyle } from '@myelin/editor/elements/text/element';
import {
  addMarkdownPageFrameToYDoc,
  DEFAULT_MARKDOWN_IMPORT_FRAME_OFFSET,
  writeMarkdownToPageFrameFragment,
} from '@myelin/editor/page-frame/markdown/import';
import { getPdfPageSizes, type PdfPageSize } from '@myelin/editor/pdf-renderer';
import { UserPrefs } from '@myelin/editor/user-prefs';
import type { YDocManager } from '@myelin/editor/ydoc-manager';
import { createBlankCanvasFile } from '@/lib/note/create';
import type {
  NativeRepository,
  NodeSearchResult,
  NoteBacklink,
  NoteSession,
  StoredNoteLink,
  VFSFileNode,
  VFSFolderNode,
  VFSNode,
  VFSNodeId,
} from '@/lib/sync';
import {
  getFileTypeForName,
  isImageFileType,
  isImportableFileType,
  isVideoFileType,
} from '@/lib/sync';
import { extractStoredNoteLinks } from '@/lib/sync/repo/note-link-index';
import {
  type RenameNoteReferencesResult,
  renameNoteReferences,
} from '@/lib/sync/repo/rename-note-references';
import { importStoragePath } from '@/pages/library/import/files';
import { anchorElements } from './anchor-writes';
import { roundBounds } from './bounds';
import { CODE_RUNNER_GUIDE } from './code-runner-guide';
import {
  DEFAULT_STROKE_COLOR,
  DEFAULT_STROKE_SIZE,
  DEFAULT_TEXT_STYLE,
  insertCanvasText,
  insertImage,
  insertLatex,
  insertPdf,
  insertStrokes,
  insertWidget,
  type McpElementChanges,
  type McpStrokeInput,
  updateElement,
} from './element-writes';
import { readMcpInk } from './handwriting';
import {
  buildMcpNoteReadModel,
  findElementMap,
  getMcpElementBounds,
  listMcpPageFrames,
  loadMcpNote,
  type McpInkReader,
  pageFrameMarkdownById,
  readMcpElement,
  readMcpNoteFull,
  readMcpPageFrame,
  summarizeMcpElement,
} from './read-model';
import { clampScreenshotMaxSize, renderMcpScreenshot } from './screenshot';
import { parseStrokePoints, readMcpStrokes } from './strokes';
import type {
  McpBounds,
  McpDirectoryListing,
  McpElementContent,
  McpElementSummary,
  McpElementWriteResult,
  McpFileImport,
  McpFileListItem,
  McpFolderListItem,
  McpNodeListItem,
  McpNoteListItem,
  McpPageFrameContent,
  McpPageFrameListing,
  McpStrokesCreated,
  McpStrokesRead,
  McpToolContentResult,
  McpToolDefinition,
} from './types';
import { WIDGET_GUIDE } from './widget-guide';
import type {
  WidgetCheck,
  WidgetProbe,
  WidgetProbeInput,
} from './widget-probe';

type ToolHandler = (args: unknown) => Promise<unknown>;
type CanvasNoteSearchResult = NodeSearchResult & { node: VFSFileNode };

const DEFAULT_NOTE_LIMIT = 50;
const RECENT_NOTE_SCAN_LIMIT = 200;
// Each listing loads the note's document, so only the best matches get one.
const SEARCH_FRAME_LISTING_LIMIT = 5;
const CREATE_FRAME_GAP = 48;
const DEFAULT_STROKE_LIMIT = 200;
const MAX_STROKE_LIMIT = 2000;

function objectArg(args: unknown): Record<string, unknown> {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return {};
  }
  return args as Record<string, unknown>;
}

function optionalString(
  args: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = args[key];
  return typeof value === 'string' ? value : undefined;
}

function requiredString(args: Record<string, unknown>, key: string): string {
  const value = optionalString(args, key);
  if (!value) {
    throw new Error(`Missing required string argument: ${key}`);
  }
  return value;
}

// Unlike requiredString, allows the empty string (e.g. clearing a frame).
function requiredText(args: Record<string, unknown>, key: string): string {
  const value = optionalString(args, key);
  if (value === undefined) {
    throw new Error(`Missing required string argument: ${key}`);
  }
  return value;
}

function requiredTrimmedString(
  args: Record<string, unknown>,
  key: string,
): string {
  const value = requiredString(args, key).trim();
  if (!value) {
    throw new Error(`Missing required string argument: ${key}`);
  }
  return value;
}

function optionalBoolean(
  args: Record<string, unknown>,
  key: string,
): boolean | undefined {
  const value = args[key];
  return typeof value === 'boolean' ? value : undefined;
}

function optionalStringArray(
  args: Record<string, unknown>,
  key: string,
): string[] | undefined {
  if (!(key in args)) {
    return undefined;
  }
  const value = args[key];
  if (!Array.isArray(value)) {
    throw new Error(`Expected string array argument: ${key}`);
  }
  return value.map((item) => {
    if (typeof item !== 'string') {
      throw new Error(`Expected string array argument: ${key}`);
    }
    return item;
  });
}

interface TextEdit {
  oldText: string;
  newText: string;
}

function textEditsArg(
  args: Record<string, unknown>,
  key = 'edits',
): TextEdit[] {
  const value = args[key];
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`Expected a non-empty ${key} array`);
  }
  return value.map((item, index) => {
    const { oldText, newText } = objectArg(item);
    if (typeof oldText !== 'string' || oldText === '') {
      throw new Error(`${key}[${index}].oldText must be a non-empty string`);
    }
    if (typeof newText !== 'string') {
      throw new Error(`${key}[${index}].newText must be a string`);
    }
    return { oldText, newText };
  });
}

function countOccurrences(text: string, search: string): number {
  let count = 0;
  for (
    let index = text.indexOf(search);
    index !== -1;
    index = text.indexOf(search, index + search.length)
  ) {
    count += 1;
  }
  return count;
}

function optionalNumber(
  args: Record<string, unknown>,
  key: string,
): number | undefined {
  const value = args[key];
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

function requiredNumber(args: Record<string, unknown>, key: string): number {
  const value = optionalNumber(args, key);
  if (value === undefined) {
    throw new Error(`Missing required number argument: ${key}`);
  }
  return value;
}

function optionalPositiveNumber(
  args: Record<string, unknown>,
  key: string,
): number | undefined {
  const value = optionalNumber(args, key);
  if (value !== undefined && value <= 0) {
    throw new Error(`${key} must be greater than zero.`);
  }
  return value;
}

function optionalRegion(args: Record<string, unknown>): McpBounds | null {
  const keys = ['x', 'y', 'width', 'height'] as const;
  const values = keys.map((key) => optionalNumber(args, key));
  if (values.every((value) => value === undefined)) {
    return null;
  }
  const [x, y, width, height] = values;
  if (
    x === undefined ||
    y === undefined ||
    width === undefined ||
    height === undefined
  ) {
    throw new Error('Give x, y, width, and height together, or none of them.');
  }
  return { x, y, width, height };
}

function textStyleArgs(args: Record<string, unknown>): Partial<TextStyle> {
  const style: Partial<TextStyle> = {};
  const fontSize = optionalPositiveNumber(args, 'fontSize');
  const color = optionalString(args, 'color')?.trim();
  const fontFamily = optionalString(args, 'fontFamily')?.trim();
  const bold = optionalBoolean(args, 'bold');
  const italic = optionalBoolean(args, 'italic');
  if (fontSize !== undefined) {
    style.fontSize = fontSize;
  }
  if (color) {
    style.color = color;
  }
  if (fontFamily) {
    style.fontFamily = fontFamily;
  }
  if (bold !== undefined) {
    style.bold = bold;
  }
  if (italic !== undefined) {
    style.italic = italic;
  }
  return style;
}

function fileNameOf(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

async function decodeImageSize(
  bytes: Uint8Array,
  path: string,
): Promise<{ width: number; height: number }> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes.slice()]));
  } catch {
    throw new Error(`Could not decode ${path} as an image.`);
  }
  const size = { width: bitmap.width, height: bitmap.height };
  bitmap.close();
  return size;
}

function unionBounds(boxes: readonly McpBounds[]): McpBounds {
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return roundBounds({
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  });
}

function optionalLimit(args: Record<string, unknown>): number {
  const limit = optionalNumber(args, 'limit');
  if (!limit) {
    return DEFAULT_NOTE_LIMIT;
  }
  return Math.max(1, Math.min(Math.trunc(limit), 200));
}

function textSchema(
  properties: Record<string, unknown>,
  required: string[] = [],
) {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  };
}

function stringArraySchema(description: string): Record<string, unknown> {
  return { type: 'array', items: { type: 'string' }, description };
}

const NOTE_ID_PROPERTY = {
  type: 'string',
  description:
    'Canvas note id from search_notes, list_notes, or list_directory; titles are not accepted.',
};

const PAGE_FRAME_ID_PROPERTY = {
  type: 'string',
  description: 'Page frame id from read_note or search_notes.',
};

const LIMIT_PROPERTY = {
  type: 'number',
  description: 'Maximum results to return. Defaults to 50, clamped to 1-200.',
};

const TAG_FILTER_PROPERTY = {
  type: 'string',
  description:
    'Only notes with exactly this tag; "work" does not match "work/q3". list_tags shows the tags in use.',
};

const PARENT_FOLDER_PROPERTY = {
  type: 'string',
  description:
    'Id of the containing folder, from list_directory. Omit to use the repository root.',
};

const MARKDOWN_PROPERTY = {
  type: 'string',
  description:
    'Page frame body as Markdown; create_page_frame lists the supported syntax.',
};

const MARKDOWN_SYNTAX_PROPERTY = {
  type: 'string',
  description:
    'Page frame body as Markdown. Supported: ATX headings, paragraphs, "- " and "1. " lists (indent nested items by two spaces), "- [ ]" / "- [x]" tasks, blockquotes and "> [!note]" callouts, fenced code blocks (the user can run these; call read_code_runner_guide before writing code meant to run), "$$" math blocks and "$...$" inline math, pipe tables, "---" rules, **bold**, *italic*, <u>underline</u>, ~~strikethrough~~, `code`, [links](url), wiki-style "[[Note Title]]" or "[[Note Title#Page Frame]]" links to other Myelin notes (resolved against note titles at import time), and "![alt](/Folder/image.png)" on its own line to show a library image or video inline - get that line from import_file. Anything else is imported as plain text.',
};

function positionProperties(subject: string): Record<string, unknown> {
  return {
    x: {
      type: 'number',
      description: `Canvas x of ${subject} in pixels.`,
    },
    y: {
      type: 'number',
      description: `Canvas y of ${subject} in pixels; y increases downward.`,
    },
  };
}

const FILE_PATH_PROPERTY = {
  type: 'string',
  description:
    'Absolute path to the file on this computer. Myelin reads the file itself, so never send its contents.',
};

const INK_COLOR_DEFAULT =
  'Defaults to "#191c1e", the adaptive ink color that turns light in dark mode.';

export const MCP_TOOL_DEFINITIONS: McpToolDefinition[] = [
  {
    name: 'list_notes',
    description:
      "Browse the user's canvas notes, returning id, title, folder path, tags, and timestamps. Use search_notes instead when you have terms to look for. Only canvas notes (.mcanvas) are listed; list_directory shows other file types. Unless sorted by recent, order is unspecified, so treat a truncated result as an arbitrary subset.",
    inputSchema: textSchema({
      folderId: {
        type: 'string',
        description:
          'Only notes anywhere beneath this folder (recursive). Omit for the whole repository.',
      },
      tag: TAG_FILTER_PROPERTY,
      sort: {
        type: 'string',
        enum: ['recent'],
        description:
          '"recent" orders by last modified, newest first - use it for "what has the user been working on".',
      },
      limit: LIMIT_PROPERTY,
    }),
  },
  {
    name: 'search_notes',
    description:
      'Keyword search across canvas note titles, tags, and saved content, returning matches ranked by relevance with a score and the terms that matched. The top matches also list their page frames (id, name, opening words), so you can read or edit a frame directly without read_note. Prefer this over list_notes whenever you know what you are looking for.',
    inputSchema: textSchema(
      {
        query: {
          type: 'string',
          description:
            'Search terms matched against note titles, tags, and saved content.',
        },
        tag: TAG_FILTER_PROPERTY,
        limit: LIMIT_PROPERTY,
      },
      ['query'],
    ),
  },
  {
    name: 'list_tags',
    description:
      'List every tag in use with the number of nodes carrying it, most used first. Tags are hierarchical, written with "/" (for example "work/q3/planning"). Call this before filtering by tag anywhere else, because the tag filters match exactly and will silently return nothing for a tag that does not exist verbatim.',
    inputSchema: textSchema({
      includeAncestors: {
        type: 'boolean',
        description:
          'When true, also report each parent segment of a hierarchical tag as its own entry, counting every node tagged beneath it - so "work/q3" contributes to "work" as well. Defaults to false, which reports only tags exactly as stored.',
      },
    }),
  },
  {
    name: 'list_directory',
    description:
      'List the direct children of one folder: subfolders (with child counts) and files of every type, not just canvas notes. Use this to explore how the user organizes their vault, or to resolve a folder id before creating or moving something. Not recursive - call again on each subfolder to go deeper.',
    inputSchema: textSchema({
      folderId: {
        type: 'string',
        description:
          'Folder to list. Omit for the repository root. Ids come from the "folders" array of a previous list_directory call, or from the "parentId" of any node.',
      },
    }),
  },
  {
    name: 'read_note',
    description:
      'Read the structure of one canvas note: its metadata plus an inventory of every element on the canvas. A Myelin note is an infinite 2D canvas, and each element carries a "kind" (page-frame, text, latex, image, pdf), an id, and pixel bounds {x, y, width, height} with y increasing downward. Page frames hold the rich text; text, latex, images, and PDFs float directly on the canvas. Ink collapses into one "stroke-group" entry whose "blocks" cluster nearby ink - a word, line, paragraph, or drawing - each with its bounds and machine-recognized text. The text may contain errors, but prefer it over a screenshot for understanding what was written; screenshot the bounds of a block only when its text looks garbled, exact wording matters, the ink is math or a diagram, or its text is empty (usually a drawing). "blocks" is null when this device cannot recognize handwriting; screenshot instead. Only snippets are included here; each element names the follow-up tool in its "reader" field. Use this first when you need to locate or modify something specific inside a note.',
    inputSchema: textSchema({ noteId: NOTE_ID_PROPERTY }, ['noteId']),
  },
  {
    name: 'read_links',
    description:
      'List the wiki-style "[[...]]" links of one canvas note with the snippet around each. Outgoing links resolve to their target note; one whose targetExists is false points at a note the user has not created yet. Incoming links show which notes reference this one - check them before renaming or deleting it.',
    inputSchema: textSchema(
      {
        noteId: NOTE_ID_PROPERTY,
        direction: {
          type: 'string',
          enum: ['outgoing', 'incoming'],
          description: 'Defaults to "outgoing".',
        },
      },
      ['noteId'],
    ),
  },
  {
    name: 'read_element',
    description:
      'Read one element in full by its id from read_note. A page frame returns its Markdown (what edit_page_frame matches against) and plain text; floating text and LaTeX return their source; a widget returns its HTML and the state it saved; an image returns dimensions, crop, and byte size but no pixels - screenshot_canvas its bounds to see it. A PDF returns pageTexts, one string per page; it has no text until its note has been opened in Myelin, and scanned PDFs never do, so when textAvailable is false do not claim to know its contents - screenshot one page instead (about the element height divided by pageCount). Strokes are read with read_strokes.',
    inputSchema: textSchema(
      {
        noteId: NOTE_ID_PROPERTY,
        elementId: {
          type: 'string',
          description: 'Element id from read_note.',
        },
      },
      ['noteId', 'elementId'],
    ),
  },
  {
    name: 'read_strokes',
    description:
      'Read freehand ink as compact vector paths, in drawing order. Use it only for geometry - letter height, slant, spacing, stroke width, stroke order - to imitate it with create_strokes, or to get stroke ids in a region. Never use it to work out what ink says: read_note already gives each block of ink as recognized text, and the paths are far more costly. Paths are simplified to within `tolerance` pixels of what was drawn. Every point is relative to the returned "origin", and each stroke points into the shared "styles" list.',
    inputSchema: textSchema(
      {
        noteId: NOTE_ID_PROPERTY,
        x: {
          type: 'number',
          description:
            'Left edge of the region to read, in canvas pixels. Give x, y, width, and height together, or none to read every stroke.',
        },
        y: { type: 'number', description: 'Top edge of the region.' },
        width: { type: 'number', description: 'Region width.' },
        height: { type: 'number', description: 'Region height.' },
        tolerance: {
          type: 'number',
          description:
            'How far, in canvas pixels, a simplified path may stray from the recorded one. Defaults to 1; 0 returns every recorded point. Coordinates are whole pixels, or tenths below a tolerance of 1 - use that for writing done while zoomed in.',
        },
        includePressure: {
          type: 'boolean',
          description:
            'Append pen pressure (0-1) as "x,y,p" to the points of strokes whose style has "pressure": true. Defaults to false.',
        },
        includeIds: {
          type: 'boolean',
          description:
            "Include each stroke's id, which update_element and delete_elements take. Defaults to false.",
        },
        limit: {
          type: 'number',
          description:
            'Maximum strokes to return. Defaults to 200, clamped to 1-2000; "total" says how many matched.',
        },
      },
      ['noteId'],
    ),
  },
  {
    name: 'screenshot_canvas',
    description:
      'Render part of a canvas note to a PNG image and return it, so you can see the note the way the user does. Use it for diagrams, sketches, math, spatial arrangement, and anything where layout carries the meaning, or to check handwriting whose recognized text in read_note looks wrong. Coordinates are canvas pixels, the same space as every "bounds" this server reports. Omit the region entirely to fit the whole note. Capture one region at a time when detail matters; transcribe only what is visible rather than guessing.',
    inputSchema: textSchema(
      {
        noteId: NOTE_ID_PROPERTY,
        x: {
          type: 'number',
          description:
            'Left edge of the region, in canvas pixels; may be negative. Omit x, y, width, and height together to frame the whole note.',
        },
        y: {
          type: 'number',
          description:
            'Top edge of the region, in canvas pixels; y increases downward.',
        },
        width: {
          type: 'number',
          description:
            'Region width in canvas pixels. A page frame is 680 wide, so roughly 800 covers one frame with margin.',
        },
        height: {
          type: 'number',
          description:
            'Region height in canvas pixels. A page frame is 880 tall.',
        },
        maxSize: {
          type: 'number',
          description:
            "Longest side of the returned image in pixels. Defaults to 1200, clamped to 64-2400. The region is never cropped to fit - it is scaled down - so a very wide region at a low maxSize renders its text illegibly. Capture a smaller region instead of raising this when you need detail; the image is never upscaled beyond the region's own pixel size.",
        },
      },
      ['noteId'],
    ),
  },
  {
    name: 'read_note_full',
    description:
      'Read everything textual in one note at once: the same inventory as read_note, plus the complete Markdown of every page frame and the full text of every canvas text and LaTeX element. Recognized handwriting is in the stroke-group blocks as in read_note; images add no text, and PDF text is left to read_element. Prefer read_note plus read_element when the note is large, since this response is not paginated or truncated and can be very long.',
    inputSchema: textSchema({ noteId: NOTE_ID_PROPERTY }, ['noteId']),
  },
  {
    name: 'read_widget_guide',
    description:
      'Return how to write a widget: the window.myelin state API, the theme CSS variables, a template, and the sizing, state, and CDN pitfalls. Call it before create_widget, and before rewriting a widget you did not write in this conversation.',
    inputSchema: textSchema({}),
  },
  {
    name: 'read_code_runner_guide',
    description:
      'Return how the user runs fenced code blocks in Myelin: supported languages, how Python output is displayed, and which plotting and interactive libraries work. Call it before writing code meant to run, especially charts, widgets, or anything interactive.',
    inputSchema: textSchema({}),
  },
  {
    name: 'create_page_frame',
    description:
      'Add a new page frame rendered from Markdown to an existing canvas note, and return the created frame. This is the way to write content into a note the user already has.',
    inputSchema: textSchema(
      {
        noteId: NOTE_ID_PROPERTY,
        markdown: MARKDOWN_SYNTAX_PROPERTY,
        displayName: {
          type: 'string',
          description:
            'Label shown on the frame in the canvas UI and usable as the "#Page Frame" part of a note link. Defaults to "Page Frame".',
        },
        x: {
          type: 'number',
          description:
            "Canvas x of the frame's top-left corner, in pixels; the canvas is unbounded and coordinates may be negative. Omit both x and y to place the frame automatically, offset from existing frames so it does not overlap them. A frame is 680x880 pixels, so leave at least that much clearance from the bounds reported by read_note if you set this manually.",
        },
        y: {
          type: 'number',
          description:
            "Canvas y of the frame's top-left corner, in pixels; y increases downward. Omit together with x for automatic placement.",
        },
      },
      ['noteId', 'markdown'],
    ),
  },
  {
    name: 'replace_page_frame_markdown',
    description:
      "Overwrite one page frame's entire body with new Markdown. Use it for rewrites; for smaller changes use edit_page_frame. Read the frame first and send the full intended content - anything you leave out is destroyed. Passing an empty string clears the frame.",
    inputSchema: textSchema(
      {
        noteId: NOTE_ID_PROPERTY,
        pageFrameId: PAGE_FRAME_ID_PROPERTY,
        markdown: MARKDOWN_PROPERTY,
      },
      ['noteId', 'pageFrameId', 'markdown'],
    ),
  },
  {
    name: 'edit_page_frame',
    description:
      'Change part of a page frame by exact find-and-replace on its Markdown, without resending the rest. Prefer this over replace_page_frame_markdown for any edit smaller than a rewrite. Edits apply in order and all-or-nothing: if any oldText is missing or matches more than once, nothing changes. Returns the ids of the frames it changed.',
    inputSchema: textSchema(
      {
        noteId: NOTE_ID_PROPERTY,
        pageFrameId: {
          type: 'string',
          description:
            'Frame to edit. Omit to search every page frame in the note; each oldText must then match exactly once across all of them.',
        },
        edits: {
          type: 'array',
          description:
            'Replacements to apply. oldText must match the Markdown exactly, including formatting such as ** and list markers, so copy it from read_element or read_note_full when the text has formatting. To insert, include neighbouring text in oldText and repeat it in newText.',
          items: {
            type: 'object',
            properties: {
              oldText: { type: 'string' },
              newText: { type: 'string' },
            },
            required: ['oldText', 'newText'],
          },
        },
      },
      ['noteId', 'edits'],
    ),
  },
  {
    name: 'create_note',
    description:
      'Create a new canvas note and return its structure, including the new id. Check with search_notes first that a suitable note does not already exist.',
    inputSchema: textSchema(
      {
        title: {
          type: 'string',
          description:
            'Note title, also its file name. A numeric suffix is appended automatically if the folder already contains this name, so the created title may differ from what you pass - read it back from the response.',
        },
        parentId: PARENT_FOLDER_PROPERTY,
        markdown: {
          ...MARKDOWN_PROPERTY,
          description: `Optional initial page frame content. Omit to create an empty canvas. ${MARKDOWN_PROPERTY.description}`,
        },
      },
      ['title'],
    ),
  },
  {
    name: 'create_folder',
    description: 'Create a new folder.',
    inputSchema: textSchema(
      {
        name: {
          type: 'string',
          description:
            'Folder name. A numeric suffix is appended automatically if the parent already contains this name, so read the final name back from the response.',
        },
        parentId: PARENT_FOLDER_PROPERTY,
      },
      ['name'],
    ),
  },
  {
    name: 'move_node',
    description:
      'Move a note, file, or folder into another folder. Note links follow the note, so links keep resolving after a move.',
    inputSchema: textSchema(
      {
        nodeId: {
          type: 'string',
          description: 'Id of the note, file, or folder to move.',
        },
        newParentId: {
          type: 'string',
          description:
            'Destination folder id. Omit to move to the repository root. Moving a folder into its own descendant is rejected.',
        },
      },
      ['nodeId'],
    ),
  },
  {
    name: 'rename_node',
    description:
      'Rename a note, file, or folder. Because "[[...]]" links reference notes by title, renaming a canvas note rewrites those links across the vault by default and reports what changed. Consider incoming read_links first to see how widely the note is referenced.',
    inputSchema: textSchema(
      {
        nodeId: {
          type: 'string',
          description: 'Id of the note, file, or folder to rename.',
        },
        newName: {
          type: 'string',
          description:
            'New name. Unlike create_note, this is not deduplicated against siblings.',
        },
        updateReferences: {
          type: 'boolean',
          description:
            'Defaults to true: rewrite "[[...]]" links in other canvas notes to the new title. Pass false to leave them pointing at the old title, which will break them. Ignored for anything other than a canvas note.',
        },
      },
      ['nodeId', 'newName'],
    ),
  },
  {
    name: 'delete_node',
    description:
      'Permanently delete a note, file, or folder. Links pointing at a deleted note are left broken and are not rewritten, so check incoming read_links first. Confirm with the user before calling this.',
    inputSchema: textSchema(
      {
        nodeId: {
          type: 'string',
          description: 'Id of the note, file, or folder to delete.',
        },
        confirm: {
          type: 'boolean',
          description:
            'Must be true. This exists so a deletion cannot happen by accident; set it only once you intend to delete.',
        },
        recursive: {
          type: 'boolean',
          description:
            'Required (true) to delete a folder that still has children, which also deletes everything inside it. Not needed for files or empty folders.',
        },
      },
      ['nodeId', 'confirm'],
    ),
  },
  {
    name: 'delete_page_frame',
    description:
      'Permanently delete one page frame and all its content from a canvas note, leaving the rest of the canvas untouched. The deleted content is returned so it can be restored with create_page_frame if this was a mistake.',
    inputSchema: textSchema(
      {
        noteId: NOTE_ID_PROPERTY,
        pageFrameId: PAGE_FRAME_ID_PROPERTY,
        confirm: {
          type: 'boolean',
          description:
            'Must be true. This exists so a deletion cannot happen by accident; set it only once you intend to delete.',
        },
      },
      ['noteId', 'pageFrameId', 'confirm'],
    ),
  },
  {
    name: 'create_canvas_text',
    description:
      'Add a floating text box to a canvas note, outside any page frame, and return it. Use it for labels and annotations at a specific spot; put document content in a page frame instead.',
    inputSchema: textSchema(
      {
        noteId: NOTE_ID_PROPERTY,
        text: {
          type: 'string',
          description: 'Plain text; "\\n" starts a new line.',
        },
        ...positionProperties("the box's top-left corner"),
        width: {
          type: 'number',
          description:
            'Wrap width in canvas pixels. Defaults to 200, so set it for anything longer than a few words.',
        },
        fontSize: {
          type: 'number',
          description: 'Font size in pixels. Defaults to 24.',
        },
        color: {
          type: 'string',
          description: `CSS color. ${INK_COLOR_DEFAULT}`,
        },
        fontFamily: {
          type: 'string',
          description: 'CSS font family. Defaults to "Inter".',
        },
        bold: { type: 'boolean', description: 'Defaults to false.' },
        italic: { type: 'boolean', description: 'Defaults to false.' },
      },
      ['noteId', 'text', 'x', 'y'],
    ),
  },
  {
    name: 'create_latex',
    description:
      'Add a floating math element to a canvas note, rendered from LaTeX with KaTeX, and return it.',
    inputSchema: textSchema(
      {
        noteId: NOTE_ID_PROPERTY,
        latex: {
          type: 'string',
          description:
            'LaTeX source in display mode, without surrounding $ or $$ delimiters.',
        },
        ...positionProperties("the formula's top-left corner"),
        fontSize: {
          type: 'number',
          description: 'Rendered size in pixels. Defaults to 16.',
        },
      },
      ['noteId', 'latex', 'x', 'y'],
    ),
  },
  {
    name: 'create_widget',
    description:
      "Add an interactive HTML widget to a canvas note and return it with widgetCheck. Call read_widget_guide first: it has the window.myelin state API, the theme CSS variables, a template, and the pitfalls. widgetCheck comes from loading the HTML in both themes: load-time errors, console logs, content height, visible text, and warnings such as sizing that stops the card fitting or unreadable text. Fix what it reports with update_element's htmlEdits.",
    inputSchema: textSchema(
      {
        noteId: NOTE_ID_PROPERTY,
        html: {
          type: 'string',
          description:
            'A complete HTML document or a fragment, up to 256 KiB. Pass this or path.',
        },
        path: {
          type: 'string',
          description:
            'Absolute path to an HTML file on this computer, instead of html. Myelin reads the file itself.',
        },
        ...positionProperties("the card's top-left corner"),
        width: {
          type: 'number',
          description: 'Card width in canvas pixels. Defaults to 640.',
        },
        height: {
          type: 'number',
          description:
            'Fixed card height in canvas pixels, including a 16 pixel drag strip. Omit to fit the content, up to 800 pixels before the widget scrolls.',
        },
      },
      ['noteId', 'x', 'y'],
    ),
  },
  {
    name: 'create_image',
    description:
      'Add an image file from this computer to a canvas note and return it. Raster formats the system can decode are accepted, such as PNG, JPEG, GIF, and WebP.',
    inputSchema: textSchema(
      {
        noteId: NOTE_ID_PROPERTY,
        path: FILE_PATH_PROPERTY,
        ...positionProperties("the image's top-left corner"),
        width: {
          type: 'number',
          description:
            "Displayed width in canvas pixels; height keeps the aspect ratio. Defaults to the image's own pixel width.",
        },
      },
      ['noteId', 'path', 'x', 'y'],
    ),
  },
  {
    name: 'import_file',
    description:
      'Copy a file from this computer into the Myelin library and return the new file. Accepted: images (PNG, JPEG, GIF, WebP, AVIF, SVG, BMP), videos (MP4, MOV, M4V, WebM, AVI, MKV), and CSV. For images and videos the response includes a Markdown embed line; put it on its own line in page frame Markdown (create_note, create_page_frame, replace_page_frame_markdown) to show the file inline. To place an image freely on the canvas instead, use create_image.',
    inputSchema: textSchema(
      {
        path: FILE_PATH_PROPERTY,
        parentId: {
          type: 'string',
          description:
            'Id of the library folder to store the file in, from list_directory. Omit to use the repository root. A numeric suffix is appended if the folder already has a file of this name, so use the returned file and markdown rather than building the path yourself.',
        },
      },
      ['path'],
    ),
  },
  {
    name: 'create_pdf',
    description:
      "Embed a PDF file from this computer in a canvas note and return it. Pages are laid out in the user's default page layout, each about 612x792 pixels for US Letter, so leave room below or beside the position. Its text is not readable through read_element or search_notes until the note has been opened in Myelin.",
    inputSchema: textSchema(
      {
        noteId: NOTE_ID_PROPERTY,
        path: FILE_PATH_PROPERTY,
        ...positionProperties("the first page's top-left corner"),
      },
      ['noteId', 'path', 'x', 'y'],
    ),
  },
  {
    name: 'create_strokes',
    description:
      "Draw freehand ink - handwriting, marks, or sketches - on a canvas note and return the new stroke ids. Points use the format read_strokes returns, so to write in the user's hand, read a sample of their ink first and match its stroke size and color, letter height, slant, spacing, and stroke order.",
    inputSchema: textSchema(
      {
        noteId: NOTE_ID_PROPERTY,
        ...positionProperties('the origin every point is relative to'),
        strokes: {
          type: 'array',
          minItems: 1,
          description:
            'Strokes in drawing order, each one continuous pen-down motion.',
          items: {
            type: 'object',
            properties: {
              points: {
                type: 'string',
                description:
                  'Space-separated "x,y" points relative to x/y, joined by straight segments in order - so space them a few pixels apart along curves. Write "x,y,p" with pressure p from 0 to 1 to vary the width along the stroke; without pressure the width is uniform.',
              },
              color: {
                type: 'string',
                description: `CSS color. ${INK_COLOR_DEFAULT}`,
              },
              size: {
                type: 'number',
                description:
                  'Stroke width in canvas pixels, at full pressure. Defaults to 8.',
              },
            },
            required: ['points'],
            additionalProperties: false,
          },
        },
      },
      ['noteId', 'x', 'y', 'strokes'],
    ),
  },
  {
    name: 'update_element',
    description:
      "Change a floating element - text, latex, image, pdf, widget, or stroke - and return it. Pass only the fields to change; a field that does not apply to the element's kind is an error. Page frames are edited with edit_page_frame or replace_page_frame_markdown.",
    inputSchema: textSchema(
      {
        noteId: NOTE_ID_PROPERTY,
        elementId: {
          type: 'string',
          description:
            'Element id, from read_note, read_strokes with includeIds, or a create tool.',
        },
        x: {
          type: 'number',
          description:
            "Any kind: new canvas x of the element's bounds' top-left corner.",
        },
        y: {
          type: 'number',
          description:
            "Any kind: new canvas y of the element's bounds' top-left corner.",
        },
        width: {
          type: 'number',
          description:
            'text: wrap width. image and pdf: displayed width, keeping the aspect ratio. widget: card width.',
        },
        height: {
          type: 'number',
          description:
            'widget only: fixed card height, which stops it fitting the content.',
        },
        htmlEdits: {
          type: 'array',
          description:
            'widget only: exact find-and-replace on the HTML, applied in order and all-or-nothing; each oldText must match once. Prefer this to html for anything smaller than a rewrite. Reloads the widget, keeping its state; the result includes widgetCheck.',
          items: {
            type: 'object',
            properties: {
              oldText: { type: 'string' },
              newText: { type: 'string' },
            },
            required: ['oldText', 'newText'],
          },
        },
        html: {
          type: 'string',
          description:
            'widget only: replaces the whole HTML and reloads the widget, keeping its state. The result includes widgetCheck.',
        },
        path: {
          type: 'string',
          description:
            'widget only: absolute path to an HTML file on this computer that replaces the whole HTML, instead of html.',
        },
        state: {
          description:
            'widget only: replaces the saved state with this JSON value, or clears it with null. A loaded widget receives it through myelin.onState.',
        },
        text: {
          type: 'string',
          description:
            'text only: replaces the whole text, dropping styling that applied to part of it.',
        },
        latex: { type: 'string', description: 'latex only: new source.' },
        fontSize: {
          type: 'number',
          description: 'text and latex: size in pixels.',
        },
        color: { type: 'string', description: 'text only: CSS color.' },
        fontFamily: {
          type: 'string',
          description: 'text only: CSS font family.',
        },
        bold: { type: 'boolean', description: 'text only.' },
        italic: { type: 'boolean', description: 'text only.' },
      },
      ['noteId', 'elementId'],
    ),
  },
  {
    name: 'anchor_elements',
    description:
      'Anchor floating elements to a page frame or PDF so they move with it, as the Anchor button in Myelin does, and return them. On a PDF each element stays where it is, pinned to the page under its center, and follows the page if the PDF is moved, resized, or reordered; move the elements onto the page first. On a page frame the elements keep their x and are moved as a group so their top sits at the start of the block containing text, and they reflow with the text from then on; text, images, and other non-ink elements reserve space in the text flow, strokes draw over it. Page frame anchors are laid out only when Myelin renders the note, so the y of page-frame-anchored elements in this response, read_note, and other tools is where they sat before anchoring (or before the text last reflowed), not where they now appear; do not use it to place other content. screenshot_canvas shows the same stale position. PDF anchors have no such lag. Anchoring an already anchored element moves its anchor.',
    inputSchema: textSchema(
      {
        noteId: NOTE_ID_PROPERTY,
        targetId: {
          type: 'string',
          description:
            'Id of the page frame or PDF to anchor to, from read_note.',
        },
        elementIds: stringArraySchema(
          'Ids of the elements to anchor - text, latex, image, or stroke - from read_note, read_strokes with includeIds, or a create tool.',
        ),
        text: {
          type: 'string',
          description:
            'Page frames only: text from the block (paragraph, heading, list, ...) to anchor at, matched exactly against its plain text. Omit to anchor at the first block.',
        },
      },
      ['noteId', 'targetId', 'elementIds'],
    ),
  },
  {
    name: 'delete_elements',
    description:
      'Permanently delete floating elements - text, latex, image, pdf, widget, or stroke - from one canvas note and return what was removed. Text and LaTeX can be recreated from the result; images, PDFs, widgets (and the state the user saved in them), and strokes cannot, so confirm with the user before deleting those. Page frames are rejected; use delete_page_frame. Nothing is deleted if any id is invalid.',
    inputSchema: textSchema(
      {
        noteId: NOTE_ID_PROPERTY,
        elementIds: stringArraySchema(
          'Ids of the elements to delete, from read_note, read_strokes with includeIds, or a create tool.',
        ),
        confirm: {
          type: 'boolean',
          description:
            'Must be true. This exists so a deletion cannot happen by accident; set it only once you intend to delete.',
        },
      },
      ['noteId', 'elementIds', 'confirm'],
    ),
  },
  {
    name: 'edit_tags',
    description:
      'Change the tags on a note, file, or folder, returning the node with its resulting tags. Provide at least one of set, add, or remove; if several are given they apply in that order. Tags are hierarchical using "/" - call list_tags first and reuse the vocabulary the user already has rather than inventing near-duplicates.',
    inputSchema: textSchema(
      {
        nodeId: {
          type: 'string',
          description: 'Id of the note, file, or folder to tag.',
        },
        set: stringArraySchema(
          'Replace all existing tags with exactly these. Destructive - read the current tags first, and prefer add/remove for incremental edits.',
        ),
        add: stringArraySchema('Tags to add, keeping existing ones.'),
        remove: stringArraySchema(
          'Tags to remove. Removal is exact, so "work" does not remove "work/q3".',
        ),
      },
      ['nodeId'],
    ),
  },
];

function isCanvasNote(node: VFSFileNode): boolean {
  return node.fileType === 'mcanvas' && !node.system;
}

// Right of everything on the canvas, top-aligned with it, so the new frame overlaps nothing.
function findFreeFramePosition(ydoc: YDocManager): { x: number; y: number } {
  if (ydoc.elements.length === 0) {
    return DEFAULT_MARKDOWN_IMPORT_FRAME_OFFSET;
  }
  let right = -Infinity;
  let top = Infinity;
  for (let index = 0; index < ydoc.elements.length; index++) {
    const bounds = getMcpElementBounds(ydoc.elements.get(index));
    right = Math.max(right, bounds.x + bounds.width);
    top = Math.min(top, bounds.y);
  }
  return { x: Math.ceil(right) + CREATE_FRAME_GAP, y: Math.floor(top) };
}

async function noteListItem(
  repository: NativeRepository,
  node: VFSFileNode,
): Promise<McpNoteListItem> {
  const path = await repository.getFolderChain(node.parentId);
  return {
    id: node.id,
    title: node.name,
    path: [...path.map((folder) => folder.name), node.name],
    fileType: node.fileType,
    tags: [...node.tags],
    createdAt: node.createdAt,
    modifiedAt: node.modifiedAt,
    preview: null,
  };
}

function normalizeTags(tags: string[]): string[] {
  const normalized = tags
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0);
  return [...new Set(normalized)];
}

async function nodePath(
  repository: NativeRepository,
  node: VFSNode,
): Promise<string[]> {
  const path = await repository.getFolderChain(node.parentId);
  return [...path.map((folder) => folder.name), node.name];
}

async function nodeListItem(
  repository: NativeRepository,
  node: VFSNode,
): Promise<McpNodeListItem> {
  const base = {
    id: node.id,
    name: node.name,
    parentId: node.parentId,
    path: await nodePath(repository, node),
    tags: [...node.tags],
    createdAt: node.createdAt,
    modifiedAt: node.modifiedAt,
  };
  if (node.type === 'folder') {
    return {
      ...base,
      type: 'folder',
      childCount: (await repository.listChildIds(node.id)).length,
    };
  }
  return {
    ...base,
    type: 'file',
    fileType: node.fileType,
  };
}

async function requireNode(
  repository: NativeRepository,
  nodeId: VFSNodeId,
): Promise<VFSNode> {
  const node = await repository.getNode(nodeId);
  if (!node) {
    throw new Error(`Node not found: ${nodeId}`);
  }
  return node;
}

async function requireCanvasNote(
  repository: NativeRepository,
  noteId: VFSNodeId,
): Promise<VFSFileNode> {
  const node = await requireNode(repository, noteId);
  if (node.type !== 'file' || node.fileType !== 'mcanvas') {
    throw new Error(`Node is not a canvas note: ${noteId}`);
  }
  return node;
}

async function targetLinkInfo(
  repository: NativeRepository,
  targetId: VFSNodeId | null,
): Promise<{
  targetName: string | null;
  targetPath: string[] | null;
  targetExists: boolean;
}> {
  if (!targetId) {
    return {
      targetName: null,
      targetPath: null,
      targetExists: false,
    };
  }

  const target = await repository.getNode(targetId);
  if (!target) {
    return {
      targetName: null,
      targetPath: null,
      targetExists: false,
    };
  }

  return {
    targetName: target.name,
    targetPath: await nodePath(repository, target),
    targetExists: true,
  };
}

async function outgoingLinkItem(
  repository: NativeRepository,
  link: StoredNoteLink,
): Promise<{
  targetId: VFSNodeId | null;
  targetTitle: string;
  targetPageFrameId: string | null;
  targetName: string | null;
  targetPath: string[] | null;
  targetExists: boolean;
  snippet: string;
}> {
  return {
    targetId: link.targetId,
    targetTitle: link.title,
    targetPageFrameId: link.pageFrameId,
    ...(await targetLinkInfo(repository, link.targetId)),
    snippet: link.snippet,
  };
}

async function backlinkItem(
  repository: NativeRepository,
  backlink: NoteBacklink,
): Promise<{
  sourceId: VFSNodeId;
  sourceName: string;
  sourcePath: string[] | null;
  targetId: VFSNodeId | null;
  targetTitle: string;
  targetPageFrameId: string | null;
  snippet: string;
}> {
  const source = await repository.getNode(backlink.sourceId);
  return {
    sourceId: backlink.sourceId,
    sourceName: backlink.sourceName,
    sourcePath: source ? await nodePath(repository, source) : null,
    targetId: backlink.targetId,
    targetTitle: backlink.title,
    targetPageFrameId: backlink.pageFrameId,
    snippet: backlink.snippet,
  };
}

async function optionalFolderId(
  repository: NativeRepository,
  folderId: string | undefined,
  key: string,
): Promise<VFSNodeId | null> {
  if (!folderId) {
    return null;
  }
  const node = await requireNode(repository, folderId);
  if (node.type !== 'folder') {
    throw new Error(`${key} is not a folder: ${folderId}`);
  }
  return folderId;
}

async function folderListItem(
  repository: NativeRepository,
  folder: VFSFolderNode,
): Promise<McpFolderListItem> {
  const item = await nodeListItem(repository, folder);
  if (item.type !== 'folder') {
    throw new Error(`Node is not a folder: ${folder.id}`);
  }
  return item;
}

async function fileListItem(
  repository: NativeRepository,
  file: VFSFileNode,
): Promise<McpFileListItem> {
  const item = await nodeListItem(repository, file);
  if (item.type !== 'file') {
    throw new Error(`Node is not a file: ${file.id}`);
  }
  return item;
}

async function collectDirectoryNotes(
  repository: NativeRepository,
  folderId: VFSNodeId | null,
  tag: string | undefined,
  notes: VFSFileNode[],
  limit: number,
): Promise<void> {
  if (notes.length >= limit) {
    return;
  }

  const [folders, files] = await repository.listDirectory(folderId);
  for (const file of files) {
    if (notes.length >= limit) {
      return;
    }
    if (isCanvasNote(file) && (!tag || file.tags.includes(tag))) {
      notes.push(file);
    }
  }
  for (const folder of folders) {
    if (notes.length >= limit) {
      return;
    }
    await collectDirectoryNotes(repository, folder.id, tag, notes, limit);
  }
}

async function noteIsInFolder(
  repository: NativeRepository,
  note: VFSFileNode,
  folderId: VFSNodeId,
): Promise<boolean> {
  const chain = await repository.getFolderChain(note.parentId);
  return chain.some((folder) => folder.id === folderId);
}

export class McpToolService {
  private readonly allowDirectWrites: () => boolean;

  constructor(
    private readonly options: {
      repository: NativeRepository;
      allowDirectWrites?: () => boolean;
      /**
       * Bytes of the file named by this call's `path` argument. The native server holds the path
       * itself, keyed to the request, so the webview never reads a path of its own choosing.
       */
      readPathArgument?: () => Promise<Uint8Array>;
      /** Loads widget HTML off-screen for its errors; absent where widgets can't run. */
      probeWidget?: WidgetProbe;
    },
  ) {
    this.allowDirectWrites = options.allowDirectWrites ?? (() => false);
  }

  listTools(): McpToolDefinition[] {
    return MCP_TOOL_DEFINITIONS;
  }

  async callTool(name: string, args: unknown): Promise<unknown> {
    const handlers: Record<string, ToolHandler> = {
      list_notes: (input) => this.listNotes(input),
      search_notes: (input) => this.searchNotes(input),
      list_tags: (input) => this.listTags(input),
      list_directory: (input) => this.listDirectory(input),
      read_note: (input) => this.readNote(input),
      read_links: (input) => this.readLinks(input),
      read_element: (input) => this.readElement(input),
      read_strokes: (input) => this.readStrokes(input),
      read_note_full: (input) => this.readNoteFull(input),
      screenshot_canvas: (input) => this.screenshotCanvas(input),
      read_code_runner_guide: async () => ({ guide: CODE_RUNNER_GUIDE }),
      read_widget_guide: async () => ({ guide: WIDGET_GUIDE }),
      create_page_frame: (input) => this.createPageFrame(input),
      replace_page_frame_markdown: (input) =>
        this.replacePageFrameMarkdown(input),
      edit_page_frame: (input) => this.editPageFrame(input),
      create_note: (input) => this.createNote(input),
      create_folder: (input) => this.createFolder(input),
      move_node: (input) => this.moveNode(input),
      rename_node: (input) => this.renameNode(input),
      delete_node: (input) => this.deleteNode(input),
      delete_page_frame: (input) => this.deletePageFrame(input),
      create_canvas_text: (input) => this.createCanvasText(input),
      create_latex: (input) => this.createLatex(input),
      create_widget: (input) => this.createWidget(input),
      create_image: (input) => this.createImage(input),
      create_pdf: (input) => this.createPdf(input),
      import_file: (input) => this.importFile(input),
      create_strokes: (input) => this.createStrokes(input),
      update_element: (input) => this.updateElement(input),
      anchor_elements: (input) => this.anchorElements(input),
      delete_elements: (input) => this.deleteElements(input),
      edit_tags: (input) => this.editTags(input),
    };
    const handler = handlers[name];
    if (!handler) {
      throw new Error(`Unknown MCP tool: ${name}`);
    }
    return handler(args);
  }

  private async listNotes(
    args: unknown,
  ): Promise<{ notes: McpNoteListItem[] }> {
    const input = objectArg(args);
    const tag = optionalString(input, 'tag')?.trim();
    const limit = optionalLimit(input);
    const folderId = await optionalFolderId(
      this.options.repository,
      optionalString(input, 'folderId'),
      'folderId',
    );
    let notes: VFSFileNode[];

    if (optionalString(input, 'sort') === 'recent') {
      const candidates = (
        await this.options.repository.getRecentFiles(RECENT_NOTE_SCAN_LIMIT)
      )
        .filter(isCanvasNote)
        .filter((node) => !tag || node.tags.includes(tag));
      notes = [];
      for (const note of candidates) {
        if (notes.length >= limit) {
          break;
        }
        if (
          !folderId ||
          (await noteIsInFolder(this.options.repository, note, folderId))
        ) {
          notes.push(note);
        }
      }
    } else {
      notes = [];
      await collectDirectoryNotes(
        this.options.repository,
        folderId,
        tag,
        notes,
        limit,
      );
    }

    return {
      notes: await Promise.all(
        notes.map((note) => noteListItem(this.options.repository, note)),
      ),
    };
  }

  private async searchNotes(args: unknown): Promise<{
    matches: Array<{
      note: McpNoteListItem;
      score: number;
      contentSnippet: string | null;
      matchedTerms: string[];
      pageFrames?: McpPageFrameListing[];
    }>;
  }> {
    const input = objectArg(args);
    const query = requiredTrimmedString(input, 'query');
    const tag = optionalString(input, 'tag')?.trim();
    const limit = optionalLimit(input);
    const results = await this.options.repository.searchNodes(query);
    const matches = results
      .filter(
        (result): result is CanvasNoteSearchResult =>
          result.node.type === 'file' && isCanvasNote(result.node),
      )
      .filter((result) => !tag || result.node.tags.includes(tag))
      .slice(0, limit);

    return {
      matches: await Promise.all(
        matches.map(async (result, index) => ({
          note: await noteListItem(this.options.repository, result.node),
          score: result.score,
          contentSnippet: result.contentSnippet,
          matchedTerms: [...result.matchedTerms],
          ...(index < SEARCH_FRAME_LISTING_LIMIT && {
            pageFrames: await listMcpPageFrames(
              this.options.repository,
              result.node.id,
            ),
          }),
        })),
      ),
    };
  }

  private async listTags(
    args: unknown,
  ): Promise<{ tags: Array<{ tag: string; count: number }> }> {
    const input = objectArg(args);
    return {
      tags: await this.options.repository.listTags(
        optionalBoolean(input, 'includeAncestors') ?? false,
      ),
    };
  }

  private async listDirectory(args: unknown): Promise<McpDirectoryListing> {
    const input = objectArg(args);
    const folderId = await optionalFolderId(
      this.options.repository,
      optionalString(input, 'folderId'),
      'folderId',
    );
    const [folders, files] =
      await this.options.repository.listDirectory(folderId);
    const folderNode =
      folderId === null
        ? null
        : ((await requireNode(
            this.options.repository,
            folderId,
          )) as VFSFolderNode);

    return {
      folder: folderNode
        ? await folderListItem(this.options.repository, folderNode)
        : null,
      folders: await Promise.all(
        folders.map((folder) =>
          folderListItem(this.options.repository, folder),
        ),
      ),
      files: await Promise.all(
        files.map((file) => fileListItem(this.options.repository, file)),
      ),
    };
  }

  private async readNote(args: unknown): Promise<unknown> {
    const input = objectArg(args);
    const noteId = requiredString(input, 'noteId');
    return buildMcpNoteReadModel(this.options.repository, noteId, this.readInk);
  }

  private async readLinks(args: unknown): Promise<unknown> {
    const input = objectArg(args);
    const noteId = requiredString(input, 'noteId');
    if (optionalString(input, 'direction') === 'incoming') {
      await requireCanvasNote(this.options.repository, noteId);
      const backlinks = await this.options.repository.getBacklinks(noteId);
      return {
        noteId,
        backlinks: await Promise.all(
          backlinks.map((backlink) =>
            backlinkItem(this.options.repository, backlink),
          ),
        ),
      };
    }
    const { ydoc } = await loadMcpNote(this.options.repository, noteId);
    const links = extractStoredNoteLinks(ydoc.doc);
    return {
      noteId,
      links: await Promise.all(
        links.map((link) => outgoingLinkItem(this.options.repository, link)),
      ),
    };
  }

  private async readElement(args: unknown): Promise<McpElementContent> {
    const input = objectArg(args);
    return readMcpElement(
      this.options.repository,
      requiredString(input, 'noteId'),
      requiredString(input, 'elementId'),
    );
  }

  private readonly readInk: McpInkReader = (noteId, ydoc) =>
    readMcpInk(this.options.repository, noteId, ydoc);

  private async readStrokes(args: unknown): Promise<McpStrokesRead> {
    const input = objectArg(args);
    const noteId = requiredString(input, 'noteId');
    const region = optionalRegion(input);
    const { ydoc } = await loadMcpNote(this.options.repository, noteId);
    return readMcpStrokes(ydoc, noteId, {
      region,
      tolerance: Math.max(0, optionalNumber(input, 'tolerance') ?? 1),
      includePressure: optionalBoolean(input, 'includePressure') ?? false,
      includeIds: optionalBoolean(input, 'includeIds') ?? false,
      limit: Math.max(
        1,
        Math.min(
          Math.trunc(optionalNumber(input, 'limit') ?? DEFAULT_STROKE_LIMIT),
          MAX_STROKE_LIMIT,
        ),
      ),
    });
  }

  private async readNoteFull(args: unknown): Promise<unknown> {
    const input = objectArg(args);
    const noteId = requiredString(input, 'noteId');
    return readMcpNoteFull(this.options.repository, noteId, this.readInk);
  }

  private async screenshotCanvas(args: unknown): Promise<McpToolContentResult> {
    const input = objectArg(args);
    const screenshot = await renderMcpScreenshot(
      this.options.repository,
      requiredString(input, 'noteId'),
      {
        x: optionalNumber(input, 'x'),
        y: optionalNumber(input, 'y'),
        width: optionalNumber(input, 'width'),
        height: optionalNumber(input, 'height'),
      },
      clampScreenshotMaxSize(optionalNumber(input, 'maxSize')),
    );

    // The rect is echoed as text so the model can map what it sees back to
    // canvas coordinates and frame a follow-up capture.
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            noteId: screenshot.noteId,
            region: screenshot.region,
          }),
        },
        {
          type: 'image',
          data: screenshot.base64,
          mimeType: screenshot.mimeType,
        },
      ],
    };
  }

  private assertWritesAllowed(): void {
    if (!this.allowDirectWrites()) {
      throw new Error(
        'Direct MCP writes are disabled. Enable direct MCP writes in Myelin Notes settings to use this tool.',
      );
    }
  }

  private async createNote(args: unknown): Promise<unknown> {
    this.assertWritesAllowed();
    const input = objectArg(args);
    const parentId = await optionalFolderId(
      this.options.repository,
      optionalString(input, 'parentId'),
      'parentId',
    );
    const title = await this.options.repository.getUniqueFileName(
      requiredTrimmedString(input, 'title'),
      parentId,
    );
    const markdown = optionalString(input, 'markdown');
    let createdId: VFSNodeId | null = null;
    let session: NoteSession | null = null;

    try {
      createdId =
        markdown === undefined
          ? await createBlankCanvasFile(
              this.options.repository,
              title,
              parentId,
            )
          : await this.options.repository.createFile(
              title,
              'mcanvas',
              parentId,
            );
      if (markdown !== undefined) {
        session = await this.options.repository.openSession(createdId);
        await addMarkdownPageFrameToYDoc(session.ydoc, markdown, {
          repository: this.options.repository,
          pageLayout: UserPrefs.get('defaultPageLayout'),
        });
        await session.save();
        await session.close();
        session = null;
      }

      const noteId = createdId;
      createdId = null;
      return buildMcpNoteReadModel(this.options.repository, noteId);
    } catch (error) {
      if (session) {
        await session.close().catch(() => {});
      }
      if (createdId) {
        await this.options.repository.deleteNode(createdId).catch(() => {});
      }
      throw error;
    }
  }

  private async createFolder(args: unknown): Promise<McpFolderListItem> {
    this.assertWritesAllowed();
    const input = objectArg(args);
    const parentId = await optionalFolderId(
      this.options.repository,
      optionalString(input, 'parentId'),
      'parentId',
    );
    const name = await this.options.repository.getUniqueFileName(
      requiredTrimmedString(input, 'name'),
      parentId,
    );
    const folderId = await this.options.repository.createFolder(name, parentId);
    const folder = await requireNode(this.options.repository, folderId);
    if (folder.type !== 'folder') {
      throw new Error(`Created node is not a folder: ${folderId}`);
    }
    return folderListItem(this.options.repository, folder);
  }

  private async moveNode(args: unknown): Promise<McpNodeListItem> {
    this.assertWritesAllowed();
    const input = objectArg(args);
    const nodeId = requiredString(input, 'nodeId');
    const node = await requireNode(this.options.repository, nodeId);
    const newParentId = await optionalFolderId(
      this.options.repository,
      optionalString(input, 'newParentId'),
      'newParentId',
    );
    if (nodeId === newParentId) {
      throw new Error('A node cannot be moved into itself.');
    }

    await this.options.repository.moveNode(nodeId, newParentId);
    const moved = await requireNode(this.options.repository, nodeId);
    if (node.parentId !== newParentId && moved.parentId !== newParentId) {
      throw new Error(
        'Could not move node. The target folder may be inside the moved folder.',
      );
    }
    return nodeListItem(this.options.repository, moved);
  }

  private async renameNode(args: unknown): Promise<{
    node: McpNodeListItem;
    referenceUpdates: RenameNoteReferencesResult | null;
  }> {
    this.assertWritesAllowed();
    const input = objectArg(args);
    const nodeId = requiredString(input, 'nodeId');
    const newName = requiredTrimmedString(input, 'newName');
    const node = await requireNode(this.options.repository, nodeId);
    const shouldUpdateReferences =
      optionalBoolean(input, 'updateReferences') !== false &&
      node.type === 'file' &&
      node.fileType === 'mcanvas';
    const backlinks = shouldUpdateReferences
      ? await this.options.repository.getBacklinks(nodeId)
      : undefined;

    await this.options.repository.renameNode(nodeId, newName);
    const referenceUpdates = shouldUpdateReferences
      ? await renameNoteReferences(
          this.options.repository,
          nodeId,
          newName,
          backlinks,
        )
      : null;

    return {
      node: await nodeListItem(
        this.options.repository,
        await requireNode(this.options.repository, nodeId),
      ),
      referenceUpdates,
    };
  }

  private async deleteNode(
    args: unknown,
  ): Promise<{ deleted: McpNodeListItem }> {
    this.assertWritesAllowed();
    const input = objectArg(args);
    const nodeId = requiredString(input, 'nodeId');
    if (optionalBoolean(input, 'confirm') !== true) {
      throw new Error('delete_node requires confirm=true.');
    }

    const node = await requireNode(this.options.repository, nodeId);
    const deleted = await nodeListItem(this.options.repository, node);
    if (node.type === 'folder') {
      const [folders, files] = await this.options.repository.listDirectory(
        node.id,
      );
      if (
        folders.length + files.length > 0 &&
        optionalBoolean(input, 'recursive') !== true
      ) {
        throw new Error(
          'delete_node requires recursive=true to delete a non-empty folder.',
        );
      }
    }

    await this.options.repository.deleteNode(nodeId);
    return { deleted };
  }

  private async deletePageFrame(
    args: unknown,
  ): Promise<{ deleted: McpPageFrameContent }> {
    this.assertWritesAllowed();
    const input = objectArg(args);
    const noteId = requiredString(input, 'noteId');
    const pageFrameId = requiredString(input, 'pageFrameId');
    if (optionalBoolean(input, 'confirm') !== true) {
      throw new Error('delete_page_frame requires confirm=true.');
    }

    const deleted = await readMcpPageFrame(
      this.options.repository,
      noteId,
      pageFrameId,
    );
    let session: NoteSession | null = null;
    try {
      session = await this.options.repository.openSession(noteId);
      const yMap = findElementMap(session.ydoc, pageFrameId);
      if (yMap.get('type') !== ElementType.PAGE_FRAME) {
        throw new Error(`Element is not a page frame: ${pageFrameId}`);
      }
      session.ydoc.removeElementMap(yMap);
      await session.save();
      return { deleted };
    } finally {
      await session?.close().catch(() => {});
    }
  }

  private async editTags(args: unknown): Promise<McpNodeListItem> {
    this.assertWritesAllowed();
    const input = objectArg(args);
    const nodeId = requiredString(input, 'nodeId');
    await requireNode(this.options.repository, nodeId);

    const set = optionalStringArray(input, 'set');
    const add = optionalStringArray(input, 'add');
    const remove = optionalStringArray(input, 'remove');
    if (set === undefined && add === undefined && remove === undefined) {
      throw new Error('edit_tags requires set, add, or remove.');
    }

    if (set !== undefined) {
      await this.options.repository.setTags(nodeId, normalizeTags(set));
    }
    for (const tag of normalizeTags(add ?? [])) {
      await this.options.repository.addTag(nodeId, tag);
    }
    for (const tag of normalizeTags(remove ?? [])) {
      await this.options.repository.removeTag(nodeId, tag);
    }

    return nodeListItem(
      this.options.repository,
      await requireNode(this.options.repository, nodeId),
    );
  }

  private async createPageFrame(args: unknown): Promise<McpPageFrameContent> {
    this.assertWritesAllowed();
    const input = objectArg(args);
    const noteId = requiredString(input, 'noteId');
    const markdown = requiredText(input, 'markdown');
    const displayName = optionalString(input, 'displayName');
    let session: NoteSession | null = null;

    try {
      session = await this.options.repository.openSession(noteId);
      const auto = findFreeFramePosition(session.ydoc);
      const offsetX = optionalNumber(input, 'x') ?? auto.x;
      const offsetY = optionalNumber(input, 'y') ?? auto.y;
      const pageFrameId = await addMarkdownPageFrameToYDoc(
        session.ydoc,
        markdown,
        {
          repository: this.options.repository,
          displayName,
          offsetX,
          offsetY,
          pageLayout: UserPrefs.get('defaultPageLayout'),
        },
      );
      await session.save();
      return readMcpPageFrame(this.options.repository, noteId, pageFrameId);
    } finally {
      await session?.close().catch(() => {});
    }
  }

  private async replacePageFrameMarkdown(args: unknown): Promise<unknown> {
    this.assertWritesAllowed();
    const input = objectArg(args);
    const noteId = requiredString(input, 'noteId');
    const pageFrameId = requiredString(input, 'pageFrameId');
    const markdown = requiredText(input, 'markdown');
    let session: NoteSession | null = null;

    try {
      session = await this.options.repository.openSession(noteId);
      const yMap = findElementMap(session.ydoc, pageFrameId);
      if (yMap.get('type') !== ElementType.PAGE_FRAME) {
        throw new Error(`Element is not a page frame: ${pageFrameId}`);
      }
      const fragment = session.ydoc.getXmlFragment(pageFrameId);
      await writeMarkdownToPageFrameFragment(markdown, fragment, {
        repository: this.options.repository,
      });
      await session.save();
      return readMcpPageFrame(this.options.repository, noteId, pageFrameId);
    } finally {
      await session?.close().catch(() => {});
    }
  }

  private async editPageFrame(args: unknown): Promise<unknown> {
    this.assertWritesAllowed();
    const input = objectArg(args);
    const noteId = requiredString(input, 'noteId');
    const pageFrameId = optionalString(input, 'pageFrameId');
    const edits = textEditsArg(input);
    const scope = pageFrameId ? 'the page frame' : "the note's page frames";

    return this.editNote(noteId, async (ydoc) => {
      const markdownById = pageFrameMarkdownById(ydoc, pageFrameId);
      const changed = new Set<string>();
      edits.forEach((edit, index) => {
        const hits = [...markdownById].filter(([, markdown]) =>
          markdown.includes(edit.oldText),
        );
        const count = hits.reduce(
          (sum, [, markdown]) => sum + countOccurrences(markdown, edit.oldText),
          0,
        );
        if (count === 0) {
          throw new Error(
            `edits[${index}].oldText was not found in ${scope}. It must match the Markdown exactly, including formatting; read_element shows it. Nothing was changed.`,
          );
        }
        if (count > 1) {
          throw new Error(
            `edits[${index}].oldText matches ${count} times in ${scope}; include more surrounding text so it matches once. Nothing was changed.`,
          );
        }
        const [id, markdown] = hits[0];
        markdownById.set(
          id,
          markdown.replace(edit.oldText, () => edit.newText),
        );
        changed.add(id);
      });
      for (const id of changed) {
        await writeMarkdownToPageFrameFragment(
          markdownById.get(id)!,
          ydoc.getXmlFragment(id),
          { repository: this.options.repository },
        );
      }
      return { noteId, editedPageFrameIds: [...changed] };
    });
  }

  // Throws before opening a session if the id is not a canvas note.
  private async editNote<T>(
    noteId: VFSNodeId,
    edit: (ydoc: YDocManager) => T | Promise<T>,
  ): Promise<T> {
    await requireCanvasNote(this.options.repository, noteId);
    let session: NoteSession | null = null;
    try {
      session = await this.options.repository.openSession(noteId);
      const result = await edit(session.ydoc);
      await session.save();
      return result;
    } finally {
      await session?.close().catch(() => {});
    }
  }

  private async readPathArgument(): Promise<Uint8Array> {
    if (!this.options.readPathArgument) {
      throw new Error('Reading local files is not available in this build.');
    }
    return this.options.readPathArgument();
  }

  private async createCanvasText(
    args: unknown,
  ): Promise<McpElementWriteResult> {
    this.assertWritesAllowed();
    const input = objectArg(args);
    const noteId = requiredString(input, 'noteId');
    const text = requiredString(input, 'text');
    const x = requiredNumber(input, 'x');
    const y = requiredNumber(input, 'y');
    const width = optionalPositiveNumber(input, 'width');
    const style = { ...DEFAULT_TEXT_STYLE, ...textStyleArgs(input) };
    return this.editNote(noteId, (ydoc) => ({
      noteId,
      element: summarizeMcpElement(
        noteId,
        ydoc,
        insertCanvasText(ydoc, { text, x, y, width, style }),
      ),
    }));
  }

  private async createLatex(args: unknown): Promise<McpElementWriteResult> {
    this.assertWritesAllowed();
    const input = objectArg(args);
    const noteId = requiredString(input, 'noteId');
    const latex = requiredTrimmedString(input, 'latex');
    const x = requiredNumber(input, 'x');
    const y = requiredNumber(input, 'y');
    const fontSize = optionalPositiveNumber(input, 'fontSize');
    return this.editNote(noteId, (ydoc) => ({
      noteId,
      element: summarizeMcpElement(
        noteId,
        ydoc,
        insertLatex(ydoc, { latex, x, y, fontSize }),
      ),
    }));
  }

  private async createWidget(args: unknown): Promise<McpElementWriteResult> {
    this.assertWritesAllowed();
    const input = objectArg(args);
    const noteId = requiredString(input, 'noteId');
    const x = requiredNumber(input, 'x');
    const y = requiredNumber(input, 'y');
    const width = optionalPositiveNumber(input, 'width');
    const height = optionalPositiveNumber(input, 'height');
    const html = await this.widgetHtmlArg(input);
    if (html === undefined) {
      throw new Error('create_widget needs html or path.');
    }
    const result = await this.editNote(noteId, (ydoc) => ({
      noteId,
      element: summarizeMcpElement(
        noteId,
        ydoc,
        insertWidget(ydoc, { html, x, y, width, height }),
      ),
    }));
    return {
      ...result,
      widgetCheck: await this.probeWidget({
        html,
        state: null,
        width: result.element.bounds.width,
        height: height === undefined ? null : result.element.bounds.height,
      }),
    };
  }

  /** The `html` argument, or the file named by `path`; undefined when neither is given. */
  private async widgetHtmlArg(
    input: Record<string, unknown>,
  ): Promise<string | undefined> {
    const html = optionalString(input, 'html');
    const path = optionalString(input, 'path');
    if (html !== undefined && path !== undefined) {
      throw new Error('Pass html or path, not both.');
    }
    if (path === undefined) {
      return html;
    }
    const bytes = await this.readPathArgument();
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      throw new Error(`${path} is not UTF-8 text.`);
    }
  }

  // After the write, so the note's session isn't held open while the frames settle.
  private async probeWidget(
    input: WidgetProbeInput,
  ): Promise<WidgetCheck | null> {
    return (await this.options.probeWidget?.(input)) ?? null;
  }

  private async createImage(args: unknown): Promise<McpElementWriteResult> {
    this.assertWritesAllowed();
    const input = objectArg(args);
    const noteId = requiredString(input, 'noteId');
    const path = requiredString(input, 'path');
    const x = requiredNumber(input, 'x');
    const y = requiredNumber(input, 'y');
    const width = optionalPositiveNumber(input, 'width');
    return this.editNote(noteId, async (ydoc) => {
      const bytes = await this.readPathArgument();
      const size = await decodeImageSize(bytes, path);
      const yMap = insertImage(ydoc, {
        bytes,
        naturalWidth: size.width,
        naturalHeight: size.height,
        x,
        y,
        width,
      });
      return { noteId, element: summarizeMcpElement(noteId, ydoc, yMap) };
    });
  }

  private async importFile(args: unknown): Promise<McpFileImport> {
    this.assertWritesAllowed();
    const input = objectArg(args);
    const path = requiredString(input, 'path');
    const { repository } = this.options;
    const parentId = await optionalFolderId(
      repository,
      optionalString(input, 'parentId'),
      'parentId',
    );
    const fileType = getFileTypeForName(fileNameOf(path));
    if (!fileType || !isImportableFileType(fileType)) {
      throw new Error(`Not a file type Myelin can import: ${path}`);
    }
    const fileId = await importStoragePath({
      path,
      name: await repository.getUniqueFileName(fileNameOf(path), parentId),
      fileType,
      repository,
      parentId,
    });
    const file = await fileListItem(
      repository,
      (await requireNode(repository, fileId)) as VFSFileNode,
    );
    const libraryPath = `/${file.path.join('/')}`;
    // The embed syntax ends the path at the first ")".
    const embeddable =
      (isImageFileType(fileType) || isVideoFileType(fileType)) &&
      !libraryPath.includes(')');
    return {
      file,
      markdown: embeddable ? `![](${libraryPath})` : null,
    };
  }

  private async createPdf(args: unknown): Promise<McpElementWriteResult> {
    this.assertWritesAllowed();
    const input = objectArg(args);
    const noteId = requiredString(input, 'noteId');
    const path = requiredString(input, 'path');
    const x = requiredNumber(input, 'x');
    const y = requiredNumber(input, 'y');
    return this.editNote(noteId, async (ydoc) => {
      const bytes = await this.readPathArgument();
      let pageSizes: PdfPageSize[];
      try {
        pageSizes = await getPdfPageSizes(bytes);
      } catch {
        throw new Error(`Could not open ${path} as a PDF.`);
      }
      const yMap = insertPdf(ydoc, {
        bytes,
        fileName: fileNameOf(path),
        pageSizes,
        x,
        y,
      });
      return { noteId, element: summarizeMcpElement(noteId, ydoc, yMap) };
    });
  }

  private async createStrokes(args: unknown): Promise<McpStrokesCreated> {
    this.assertWritesAllowed();
    const input = objectArg(args);
    const noteId = requiredString(input, 'noteId');
    const origin = {
      x: requiredNumber(input, 'x'),
      y: requiredNumber(input, 'y'),
    };
    const rawStrokes = input.strokes;
    if (!Array.isArray(rawStrokes) || rawStrokes.length === 0) {
      throw new Error('create_strokes requires a non-empty strokes array.');
    }
    const strokes = rawStrokes.map((raw, index): McpStrokeInput => {
      const label = `strokes[${index}]`;
      const stroke = objectArg(raw);
      const parsed = parseStrokePoints(
        requiredString(stroke, 'points'),
        origin,
        `${label}.points`,
      );
      return {
        ...parsed,
        color: optionalString(stroke, 'color')?.trim() || DEFAULT_STROKE_COLOR,
        size: optionalPositiveNumber(stroke, 'size') ?? DEFAULT_STROKE_SIZE,
      };
    });

    return this.editNote(noteId, (ydoc) => {
      const bounds = insertStrokes(ydoc, strokes).map((yMap) =>
        summarizeMcpElement(noteId, ydoc, yMap),
      );
      return {
        noteId,
        strokeIds: bounds.map((element) => element.id),
        bounds: unionBounds(bounds.map((element) => element.bounds)),
      };
    });
  }

  private async updateElement(args: unknown): Promise<McpElementWriteResult> {
    this.assertWritesAllowed();
    const input = objectArg(args);
    const noteId = requiredString(input, 'noteId');
    const elementId = requiredString(input, 'elementId');
    const changes: McpElementChanges = {
      x: optionalNumber(input, 'x'),
      y: optionalNumber(input, 'y'),
      width: optionalPositiveNumber(input, 'width'),
      height: optionalPositiveNumber(input, 'height'),
      text: optionalString(input, 'text'),
      latex: optionalString(input, 'latex'),
      html: await this.widgetHtmlArg(input),
      htmlEdits:
        input.htmlEdits === undefined
          ? undefined
          : textEditsArg(input, 'htmlEdits'),
      state: input.state,
      ...textStyleArgs(input),
    };
    const { result, probe } = await this.editNote(noteId, (ydoc) => {
      const yMap = findElementMap(ydoc, elementId);
      updateElement(ydoc, yMap, changes);
      const element = summarizeMcpElement(noteId, ydoc, yMap);
      const state = yMap.get('state');
      return {
        result: { noteId, element },
        probe: {
          html: String(yMap.get('html') ?? ''),
          state: typeof state === 'string' ? state : null,
          width: element.bounds.width,
          height: yMap.get('autoSize') === false ? element.bounds.height : null,
        },
      };
    });
    if (changes.html === undefined && changes.htmlEdits === undefined) {
      return result;
    }
    return { ...result, widgetCheck: await this.probeWidget(probe) };
  }

  private async anchorElements(
    args: unknown,
  ): Promise<{ noteId: VFSNodeId; elements: McpElementSummary[] }> {
    this.assertWritesAllowed();
    const input = objectArg(args);
    const noteId = requiredString(input, 'noteId');
    const targetId = requiredString(input, 'targetId');
    const elementIds = optionalStringArray(input, 'elementIds') ?? [];
    if (elementIds.length === 0) {
      throw new Error('anchor_elements requires at least one element id.');
    }
    if (elementIds.includes(targetId)) {
      throw new Error(`${targetId} cannot be anchored to itself.`);
    }
    const text = optionalString(input, 'text');
    return this.editNote(noteId, (ydoc) => {
      const elements = [...new Set(elementIds)].map((id) => ({
        id,
        yMap: findElementMap(ydoc, id),
      }));
      anchorElements(ydoc, findElementMap(ydoc, targetId), elements, text);
      return {
        noteId,
        elements: elements.map(({ yMap }) =>
          summarizeMcpElement(noteId, ydoc, yMap),
        ),
      };
    });
  }

  private async deleteElements(
    args: unknown,
  ): Promise<{ noteId: VFSNodeId; deleted: McpElementSummary[] }> {
    this.assertWritesAllowed();
    const input = objectArg(args);
    const noteId = requiredString(input, 'noteId');
    const elementIds = optionalStringArray(input, 'elementIds') ?? [];
    if (elementIds.length === 0) {
      throw new Error('delete_elements requires at least one element id.');
    }
    if (optionalBoolean(input, 'confirm') !== true) {
      throw new Error('delete_elements requires confirm=true.');
    }

    return this.editNote(noteId, (ydoc) => {
      const yMaps = [...new Set(elementIds)].map((id) => {
        const yMap = findElementMap(ydoc, id);
        if (yMap.get('type') === ElementType.PAGE_FRAME) {
          throw new Error(
            `${id} is a page frame; delete it with delete_page_frame.`,
          );
        }
        return yMap;
      });
      const deleted = yMaps.map((yMap) =>
        summarizeMcpElement(noteId, ydoc, yMap),
      );
      ydoc.transact(() => {
        for (const yMap of yMaps) {
          ydoc.removeElementMap(yMap);
        }
      });
      return { noteId, deleted };
    });
  }
}
