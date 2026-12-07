import type {
  McpDirectoryListing,
  McpNoteListItem,
  McpNoteReadModel,
  McpPageFrameContent,
  McpPageFrameListing,
} from '../types';

export type ToolCall = <T>(
  tool: string,
  args: Record<string, unknown>,
) => Promise<T>;

export interface BenchmarkTask {
  name: string;
  /** What the user asks; counted as input on every turn. */
  prompt: string;
  /** The ideal call sequence a competent agent would make, reading ids from earlier responses. */
  run: (call: ToolCall) => Promise<void>;
}

interface SearchResult {
  matches: Array<{
    note: { id: string; title: string };
    pageFrames?: McpPageFrameListing[];
  }>;
}

async function findNote(call: ToolCall, query: string): Promise<string> {
  const { matches } = await call<SearchResult>('search_notes', { query });
  if (!matches[0]) {
    throw new Error(`No note matches "${query}"`);
  }
  return matches[0].note.id;
}

function pageFrames(note: McpNoteReadModel) {
  return note.elements.filter((element) => element.kind === 'page-frame');
}

export const BENCHMARK_TASKS: BenchmarkTask[] = [
  {
    name: 'summarize note',
    prompt: 'Summarize my thermodynamics lecture notes.',
    async run(call) {
      const noteId = await findNote(call, 'thermodynamics');
      await call('read_note_full', { noteId });
    },
  },
  {
    name: 'fix typo',
    prompt:
      'There is a typo "entropyy" somewhere in my thermodynamics notes, fix it.',
    async run(call) {
      const noteId = await findNote(call, 'thermodynamics');
      await call('edit_page_frame', {
        noteId,
        edits: [{ oldText: 'entropyy', newText: 'entropy' }],
      });
    },
  },
  {
    name: 'append action item',
    prompt:
      'Add "Maria: send vendor quotes by Friday" to the action items of the latest Atlas sync.',
    async run(call) {
      const { matches } = await call<SearchResult>('search_notes', {
        query: 'Project Atlas',
      });
      const noteId = matches[0].note.id;
      const latest = matches[0].pageFrames?.find((f) =>
        f.snippet.includes('Nov 4'),
      );
      if (!latest) {
        throw new Error('Latest sync frame not found');
      }
      const frame = await call<McpPageFrameContent>('read_element', {
        noteId,
        elementId: latest.id,
      });
      const lastLine = frame.markdown.trimEnd().split('\n').at(-1)!;
      await call('edit_page_frame', {
        noteId,
        pageFrameId: latest.id,
        edits: [
          {
            oldText: lastLine,
            newText: `${lastLine}\n- Maria: send vendor quotes by Friday.`,
          },
        ],
      });
    },
  },
  {
    name: 'tag folder',
    prompt: 'Tag every note in my Physics folder with exam/final.',
    async run(call) {
      const root = await call<McpDirectoryListing>('list_directory', {});
      const physics = root.folders.find((f) => f.name === 'Physics');
      if (!physics) {
        throw new Error('Physics folder not found');
      }
      const listing = await call<McpDirectoryListing>('list_directory', {
        folderId: physics.id,
      });
      for (const file of listing.files) {
        await call('edit_tags', { nodeId: file.id, add: ['exam/final'] });
      }
    },
  },
  {
    name: 'find backlinks',
    prompt: 'Which of my notes reference Project Atlas?',
    async run(call) {
      const noteId = await findNote(call, 'Project Atlas');
      await call('read_links', { noteId, direction: 'incoming' });
    },
  },
  {
    name: 'annotate canvas',
    prompt:
      'Put the ideal gas law next to the first page of my thermodynamics notes, with a short label.',
    async run(call) {
      const noteId = await findNote(call, 'thermodynamics');
      const note = await call<McpNoteReadModel>('read_note', { noteId });
      const first = pageFrames(note)[0];
      if (!first) {
        throw new Error('No page frame');
      }
      const x = first.bounds.x + first.bounds.width + 40;
      await call('create_canvas_text', {
        noteId,
        text: 'Ideal gas law',
        x,
        y: first.bounds.y,
      });
      await call('create_latex', {
        noteId,
        latex: 'PV = nRT',
        x,
        y: first.bounds.y + 40,
      });
    },
  },
  {
    name: 'recent work',
    prompt: 'What was I working on most recently?',
    async run(call) {
      const { notes } = await call<{ notes: McpNoteListItem[] }>('list_notes', {
        sort: 'recent',
        limit: 10,
      });
      if (!notes[0]) {
        throw new Error('No notes');
      }
      await call('read_note', { noteId: notes[0].id });
    },
  },
];
