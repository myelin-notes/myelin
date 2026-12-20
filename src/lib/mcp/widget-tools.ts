import {
  optionalPositiveNumber,
  optionalString,
  requiredNumber,
  requiredString,
  textEditsArg,
} from './args';
import type { McpElementChanges } from './element-writes';
import { NOTE_ID_PROPERTY, positionProperties, textSchema } from './schema';
import type { McpToolDefinition } from './types';

type ReadPathArgument = () => Promise<Uint8Array>;

export const READ_WIDGET_GUIDE_TOOL: McpToolDefinition = {
  name: 'read_widget_guide',
  description:
    'Return how to write a widget: the window.myelin state API, the theme CSS variables, a template, and the sizing, state, and CDN pitfalls. Call it before create_widget, and before rewriting a widget you did not write in this conversation.',
  inputSchema: textSchema({}),
};

export const CREATE_WIDGET_TOOL: McpToolDefinition = {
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
};

/** update_element's widget-only properties. */
export const WIDGET_UPDATE_PROPERTIES = {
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
};

/** The `html` argument, or the file named by `path`; undefined when neither is given. */
async function widgetHtmlArg(
  input: Record<string, unknown>,
  readPathArgument: ReadPathArgument,
): Promise<string | undefined> {
  const html = optionalString(input, 'html');
  const path = optionalString(input, 'path');
  if (html !== undefined && path !== undefined) {
    throw new Error('Pass html or path, not both.');
  }
  if (path === undefined) {
    return html;
  }
  const bytes = await readPathArgument();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error(`${path} is not UTF-8 text.`);
  }
}

export interface CreateWidgetArgs {
  noteId: string;
  html: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
}

export async function createWidgetArgs(
  input: Record<string, unknown>,
  readPathArgument: ReadPathArgument,
): Promise<CreateWidgetArgs> {
  const noteId = requiredString(input, 'noteId');
  const x = requiredNumber(input, 'x');
  const y = requiredNumber(input, 'y');
  const width = optionalPositiveNumber(input, 'width');
  const height = optionalPositiveNumber(input, 'height');
  const html = await widgetHtmlArg(input, readPathArgument);
  if (html === undefined) {
    throw new Error('create_widget needs html or path.');
  }
  return { noteId, html, x, y, width, height };
}

export async function widgetChangeArgs(
  input: Record<string, unknown>,
  readPathArgument: ReadPathArgument,
): Promise<Pick<McpElementChanges, 'height' | 'html' | 'htmlEdits' | 'state'>> {
  return {
    height: optionalPositiveNumber(input, 'height'),
    html: await widgetHtmlArg(input, readPathArgument),
    htmlEdits:
      input.htmlEdits === undefined
        ? undefined
        : textEditsArg(input, 'htmlEdits'),
    state: input.state,
  };
}
