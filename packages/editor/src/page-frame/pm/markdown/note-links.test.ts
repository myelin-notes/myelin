import type { Node as PMNode } from 'prosemirror-model';
import { EditorState, TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { describe, expect, it, vi } from 'vitest';
import { NOTE_LINK_OPEN_REQUEST_EVENT } from '../../../events';
import { parseMarkdownToDoc } from '../../markdown/parser';
import { serializeDocToMarkdown } from '../../markdown/serializer';
import { schema } from '../schema';
import { typeText } from '../type-text.test-helper';
import {
  buildRenamePageFrameLinkReferencesTransaction,
  buildResolvedNoteLinkTransaction,
  noteLinkInputRules,
  noteLinkPlugin,
  renameNoteLinkReferencesDoc,
  renameNoteLinkReferenceTitle,
  renamePageFrameLinkReferencesDoc,
  renamePageFrameLinkReferenceTitle,
  resolveNoteLinksInDoc,
} from './note-links';

function noteLink(title: string, noteId: string | null = null): PMNode {
  return schema.nodes.noteLink.create({ title, noteId });
}

function docOf(...content: (string | PMNode)[]): PMNode {
  return schema.nodes.doc.create(null, [
    schema.nodes.paragraph.create(
      null,
      content.map((part) =>
        typeof part === 'string' ? schema.text(part) : part,
      ),
    ),
  ]);
}

function typeInto(doc: PMNode, text: string): PMNode {
  const state = EditorState.create({ schema, doc });
  const atEnd = state.apply(
    state.tr.setSelection(TextSelection.atEnd(state.doc)),
  );
  return typeText(atEnd, text, noteLinkInputRules(schema)).doc;
}

describe('note-link input rule', () => {
  it('turns a typed [[title]] into a note link', () => {
    expect(
      typeInto(docOf('See '), '[[Projects/Alpha#Draft]]').toJSON(),
    ).toEqual(docOf('See ', noteLink('Projects/Alpha#Draft')).toJSON());
  });

  it('leaves brackets inside inline code alone', () => {
    const code = schema.text('x', [schema.marks.code.create()]);
    const state = EditorState.create({ schema, doc: docOf(code) });
    const typed = typeText(
      state.apply(
        state.tr
          .setSelection(TextSelection.atEnd(state.doc))
          .addStoredMark(schema.marks.code.create()),
      ),
      '[[a]]',
      noteLinkInputRules(schema),
    );
    expect(typed.doc.textContent).toBe('x[[a]]');
  });
});

describe('note-link resolution', () => {
  it('fills in ids for unresolved links', async () => {
    const doc = await resolveNoteLinksInDoc(
      docOf(noteLink('Alpha Note')),
      schema,
      async () => ({ noteId: 'note-1', pageFrameId: null }),
    );
    expect(doc.toJSON()).toEqual(
      docOf(noteLink('Alpha Note', 'note-1')).toJSON(),
    );
  });

  it('never overwrites an id the link already has', () => {
    const state = EditorState.create({
      schema,
      doc: docOf(noteLink('Alpha Note', 'note-2')),
    });
    expect(
      buildResolvedNoteLinkTransaction(
        state,
        schema,
        new Map([['Alpha Note', { noteId: 'note-1', pageFrameId: null }]]),
      ),
    ).toBeNull();
  });
});

describe('note-link renames', () => {
  it('renames resolved note-link references while preserving frame', async () => {
    const doc = await resolveNoteLinksInDoc(
      parseMarkdownToDoc(
        'See [[Projects/Alpha Note#Draft]] and [[Other]].',
        schema,
      ),
      schema,
      async (title) => ({
        noteId: title.startsWith('Projects/Alpha Note') ? 'note-1' : null,
        pageFrameId: null,
      }),
    );

    const result = renameNoteLinkReferencesDoc(
      doc,
      schema,
      'note-1',
      'Renamed Note',
    );

    expect(result.count).toBe(1);
    expect(serializeDocToMarkdown(result.doc)).toBe(
      'See [[Projects/Renamed Note#Draft]] and [[Other]].\n',
    );
  });

  it('renames the last path segment in note-link titles', () => {
    expect(renameNoteLinkReferenceTitle('Archive/Alpha#Research', 'Beta')).toBe(
      'Archive/Beta#Research',
    );
  });

  it('renames only the page-frame fragment in note-link titles', () => {
    expect(
      renamePageFrameLinkReferenceTitle('Archive/Alpha#Research', 'Findings'),
    ).toBe('Archive/Alpha#Findings');
  });

  it('leaves titles without a page-frame fragment unchanged', () => {
    expect(renamePageFrameLinkReferenceTitle('Archive/Alpha', 'Anything')).toBe(
      'Archive/Alpha',
    );
  });

  it('escapes hash in renamed note name', () => {
    expect(
      renameNoteLinkReferenceTitle('Archive/Alpha#Research', 'Plan #B'),
    ).toBe('Archive/Plan \\#B#Research');
  });

  it('escapes hash in renamed page-frame name', () => {
    expect(
      renamePageFrameLinkReferenceTitle(
        'Archive/Alpha#Research',
        'Plan #2 draft',
      ),
    ).toBe('Archive/Alpha#Plan \\#2 draft');
  });

  it('preserves escaped hash in note target when renaming the frame', () => {
    expect(renamePageFrameLinkReferenceTitle('Foo\\#Bar#Old', 'New')).toBe(
      'Foo\\#Bar#New',
    );
  });

  it('rewrites page-frame link titles in a doc when the frame is renamed', async () => {
    const doc = await resolveNoteLinksInDoc(
      parseMarkdownToDoc(
        'See [[Alpha Note#Draft]] and [[Alpha Note#Final]].',
        schema,
      ),
      schema,
      async (title) => ({
        noteId: 'note-1',
        pageFrameId: title.endsWith('#Draft') ? 'frame-draft' : null,
      }),
    );

    const result = renamePageFrameLinkReferencesDoc(
      doc,
      schema,
      'frame-draft',
      'Outline',
    );

    expect(result.count).toBe(1);
    expect(serializeDocToMarkdown(result.doc)).toBe(
      'See [[Alpha Note#Outline]] and [[Alpha Note#Final]].\n',
    );
  });

  it('builds null transaction when no link references the renamed frame', () => {
    const state = EditorState.create({
      schema,
      doc: docOf(
        schema.nodes.noteLink.create({
          title: 'Alpha Note#Other',
          noteId: 'note-1',
          pageFrameId: 'frame-other',
        }),
      ),
    });

    expect(
      buildRenamePageFrameLinkReferencesTransaction(
        state,
        schema,
        'frame-missing',
        'New Name',
      ),
    ).toBeNull();
  });
});

describe('noteLinkPlugin', () => {
  it('requests navigation to the note link on cmd-click', () => {
    const plugin = noteLinkPlugin(schema);
    const handleClick = plugin.props.handleClick;
    const dispatchedEvents: CustomEvent[] = [];
    const view = {
      dom: {
        dispatchEvent: vi.fn((event: Event) => {
          dispatchedEvents.push(event as CustomEvent);
          return true;
        }),
      },
    } as unknown as EditorView;
    const target = {
      closest(selector: string) {
        return selector === '[data-note-link-title]' ? this : null;
      },
      getAttribute(name: string) {
        if (name === 'data-note-link-title') {
          return 'Alpha Note';
        }
        return name === 'data-note-id' ? 'note-1' : null;
      },
    };
    const preventDefault = vi.fn();
    const event = {
      metaKey: true,
      ctrlKey: false,
      target,
      preventDefault,
    } as unknown as MouseEvent;

    expect(handleClick?.call(plugin, view, 1, event)).toBe(true);
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(view.dom.dispatchEvent).toHaveBeenCalledOnce();
    expect(dispatchedEvents[0]?.type).toBe(NOTE_LINK_OPEN_REQUEST_EVENT);
    expect(dispatchedEvents[0]?.bubbles).toBe(true);
    expect(dispatchedEvents[0]?.detail).toEqual({
      title: 'Alpha Note',
      noteId: 'note-1',
      pageFrameId: null,
    });
  });
});
