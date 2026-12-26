import { afterEach, describe, expect, it, vi } from 'vitest';
import { ElementType } from '@myelin/editor/elements/element-type';
import {
  docFromJson,
  getDocText,
  textSchema,
} from '@myelin/editor/elements/text/rich-text';
import { addMarkdownPage } from '@myelin/editor/page-frame/markdown/import';
import { resolveLibraryMediaNode } from '@myelin/editor/page-frame/media-path/resolution';
import { getPdfPageSizes } from '@myelin/editor/pdf-renderer';
import { buildCanvas } from '@/lib/sync/open-canvas';
import { getRepositoryTestStorage } from '@/test/repository-test-utils';
import { TestRepository } from '@/test/test-repository';
import { findElement, getMcpElementBounds, withMcpNote } from './read-model';
import { McpToolService } from './tools';
import type {
  McpElementWriteResult,
  McpFileImport,
  McpStrokesCreated,
} from './types';
import type { WidgetCheck, WidgetProbeInput } from './widget-probe';

vi.mock('@myelin/editor/pdf-renderer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@myelin/editor/pdf-renderer')>()),
  getPdfPageSizes: vi.fn(),
}));

let repositoryCounter = 0;

async function createNote() {
  repositoryCounter += 1;
  const repository = new TestRepository(
    `repositories/mcp-element-tools-${repositoryCounter}`,
  );
  await repository.initialize();
  let pageFrameId = '';
  const bytes = await buildCanvas(repository, async (document) => {
    pageFrameId = await addMarkdownPage(document, '# Notes', {});
  });
  const noteId = await repository.createFile(
    'Element Note',
    'myelin',
    null,
    bytes,
  );
  return { repository, noteId, pageFrameId };
}

function writer(
  repository: TestRepository,
  readPathArgument?: () => Promise<Uint8Array>,
) {
  return new McpToolService({
    repository,
    allowDirectWrites: () => true,
    readPathArgument,
  });
}

async function storedElement(
  repository: TestRepository,
  noteId: string,
  elementId: string,
) {
  return withMcpNote(
    repository,
    noteId,
    ({ document }) => findElement(document, elementId).fields,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('MCP element write tools', () => {
  it('blocks every element write unless direct writes are allowed', async () => {
    const { repository, noteId } = await createNote();
    const readPathArgument = vi.fn(async () => new Uint8Array());
    const service = new McpToolService({
      repository,
      allowDirectWrites: () => false,
      readPathArgument,
    });

    for (const tool of [
      'create_canvas_text',
      'create_latex',
      'create_widget',
      'create_image',
      'create_pdf',
      'import_file',
      'create_strokes',
      'update_element',
      'anchor_elements',
      'delete_elements',
    ]) {
      await expect(
        service.callTool(tool, { noteId, path: '/tmp/file' }),
      ).rejects.toThrow('Direct MCP writes are disabled');
    }
    expect(readPathArgument).not.toHaveBeenCalled();
  });

  it('reads written strokes back as the same paths, relative to the region', async () => {
    const { repository, noteId } = await createNote();
    const service = writer(repository);

    const created = (await service.callTool('create_strokes', {
      noteId,
      x: 1000,
      y: 500,
      strokes: [
        { points: '0,0 10,4 20,0', color: '#223344', size: 3 },
        { points: '5,10 5,30', color: '#223344', size: 3 },
        { points: '30,0,0.2 40,10,0.9', size: 2 },
      ],
    })) as McpStrokesCreated;
    await service.callTool('create_strokes', {
      noteId,
      x: 5000,
      y: 5000,
      strokes: [{ points: '0,0 10,10' }],
    });

    expect(created.strokeIds).toHaveLength(3);
    await expect(
      service.callTool('read_strokes', {
        noteId,
        x: 1000,
        y: 500,
        width: 100,
        height: 100,
        tolerance: 0,
        includePressure: true,
      }),
    ).resolves.toEqual({
      noteId,
      origin: { x: 1000, y: 500 },
      total: 3,
      styles: [
        { color: '#223344', size: 3, pressure: false },
        { color: '#191c1e', size: 2, pressure: true },
      ],
      strokes: [
        { style: 0, points: '0,0 10,4 20,0' },
        { style: 0, points: '5,10 5,30' },
        // The pen smooths pressure, so the second point stays under what was asked for.
        {
          style: 1,
          points: expect.stringMatching(/^30,0,0\.(19|2) 40,10,0\.[3-8]\d?$/),
        },
      ],
    });
  });

  it('simplifies paths without losing corners or the far side of a closed loop', async () => {
    const { repository, noteId } = await createNote();
    const service = writer(repository);
    await service.callTool('create_strokes', {
      noteId,
      x: 0,
      y: 0,
      strokes: [
        { points: '0,0 10,0 20,0 30,0' },
        {
          points: '0,100 5,100 10,100 10,105 10,110 5,110 0,110 0,105 0,100',
        },
      ],
    });

    const read = (await service.callTool('read_strokes', {
      noteId,
      x: 0,
      y: 0,
      width: 200,
      height: 200,
    })) as { strokes: { points: string }[] };

    expect(read.strokes.map((stroke) => stroke.points)).toEqual([
      '0,0 30,0',
      '0,100 10,100 10,110 0,110 0,100',
    ]);
  });

  it('creates canvas text and edits it in the rich text the canvas renders', async () => {
    const { repository, noteId } = await createNote();
    const service = writer(repository);

    const created = (await service.callTool('create_canvas_text', {
      noteId,
      text: 'Label',
      x: 100,
      y: 200,
      width: 300,
      fontSize: 20,
    })) as McpElementWriteResult;
    expect(created.element).toMatchObject({
      kind: 'text',
      text: 'Label',
      bounds: { x: 100, y: 200, width: 300 },
      style: { color: '#191c1e', fontSize: 20, fontFamily: 'Inter' },
    });

    const elementId = created.element.id;
    await service.callTool('update_element', {
      noteId,
      elementId,
      text: 'Renamed\nlabel',
      color: '#ff0000',
      x: 150,
    });

    await expect(
      service.callTool('read_element', { noteId, elementId }),
    ).resolves.toMatchObject({
      text: 'Renamed\nlabel',
      bounds: { x: 150, y: 200 },
    });
    const stored = await storedElement(repository, noteId, elementId);
    const richText = docFromJson(stored.richText, '');
    expect(getDocText(richText)).toBe('Renamed\nlabel');
    expect(stored.color).toBe('#ff0000');
  });

  it('restyles over per-run marks and moves anchored elements with their anchor', async () => {
    const { repository, noteId, pageFrameId } = await createNote();
    const session = await repository.openSession(noteId);
    const elementId = crypto.randomUUID();
    session.document.add(ElementType.TEXT, elementId, {
      offsetX: 50,
      offsetY: 60,
      scaleX: 1,
      scaleY: 1,
      text: 'Hi',
      fontSize: 24,
      richText: textSchema
        .node('doc', null, [
          textSchema.text('Hi', [
            textSchema.marks.textStyle.create({ fontSize: 12 }),
          ]),
        ])
        .toJSON(),
      boxWidth: 200,
      boxHeight: 40,
    });
    await session.save();
    await session.close();
    await writer(repository).callTool('anchor_elements', {
      noteId,
      targetId: pageFrameId,
      elementIds: [elementId],
    });

    await writer(repository).callTool('update_element', {
      noteId,
      elementId,
      fontSize: 30,
      x: 70,
      y: 90,
    });

    const stored = await storedElement(repository, noteId, elementId);
    expect(stored.fontSize).toBe(30);
    // No run keeps a size of its own.
    expect(JSON.stringify(stored.richText)).not.toContain('"fontSize":12');
    expect(stored.offsetX).toBe(70);
    expect(stored.offsetY).toBe(90);
  });

  it('rejects fields that do not apply and deletes nothing when any id is invalid', async () => {
    const { repository, noteId, pageFrameId } = await createNote();
    const service = writer(repository);
    const latex = (await service.callTool('create_latex', {
      noteId,
      latex: 'e^{i\\pi}',
      x: 0,
      y: 0,
    })) as McpElementWriteResult;

    await expect(
      service.callTool('update_element', {
        noteId,
        elementId: latex.element.id,
        width: 100,
      }),
    ).rejects.toThrow('width does not apply to latex elements');
    await expect(
      service.callTool('update_element', {
        noteId,
        elementId: pageFrameId,
        x: 0,
      }),
    ).rejects.toThrow('replace_page_frame_markdown');
    await expect(
      service.callTool('delete_elements', {
        noteId,
        elementIds: [latex.element.id, pageFrameId],
        confirm: true,
      }),
    ).rejects.toThrow('delete_page_frame');
    await expect(
      service.callTool('read_element', { noteId, elementId: latex.element.id }),
    ).resolves.toMatchObject({ latex: 'e^{i\\pi}' });

    await expect(
      service.callTool('delete_elements', {
        noteId,
        elementIds: [latex.element.id],
        confirm: true,
      }),
    ).resolves.toMatchObject({
      deleted: [{ kind: 'latex', latex: 'e^{i\\pi}' }],
    });
    await expect(
      service.callTool('read_element', { noteId, elementId: latex.element.id }),
    ).rejects.toThrow('Element not found');
  });

  it('embeds an image read from the path and resizes it by width', async () => {
    const { repository, noteId } = await createNote();
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => ({ width: 400, height: 200, close() {} })),
    );
    const service = writer(repository, async () => new Uint8Array([1, 2, 3]));

    const created = (await service.callTool('create_image', {
      noteId,
      path: '/Users/me/photo.png',
      x: 10,
      y: 20,
      width: 100,
    })) as McpElementWriteResult;
    expect(created.element).toMatchObject({
      kind: 'image',
      naturalWidth: 400,
      naturalHeight: 200,
      byteLength: 3,
      bounds: { x: 10, y: 20, width: 100, height: 50 },
    });

    await expect(
      service.callTool('update_element', {
        noteId,
        elementId: created.element.id,
        width: 200,
      }),
    ).resolves.toMatchObject({
      element: { bounds: { x: 10, y: 20, width: 200, height: 100 } },
    });
  });

  it('imports a file into a folder and returns an embed path that resolves to it', async () => {
    const { repository } = await createNote();
    const folderId = await repository.createFolder('My Pics', null);
    await repository.createFile('cat.png', 'png', folderId, new Uint8Array());
    await getRepositoryTestStorage().writeFile(
      '/Users/me/cat.png',
      new Uint8Array([7, 8, 9]),
    );

    const imported = (await writer(repository).callTool('import_file', {
      path: '/Users/me/cat.png',
      parentId: folderId,
    })) as McpFileImport;

    expect(imported.markdown).toBe('![](/My Pics/cat.png 1)');
    const resolved = await resolveLibraryMediaNode(
      repository,
      '/My Pics/cat.png 1',
    );
    expect(resolved?.id).toBe(imported.file.id);
    expect(await repository.readFileBytes(imported.file.id)).toEqual(
      new Uint8Array([7, 8, 9]),
    );
  });

  it('rejects unsupported file types without importing them', async () => {
    const { repository } = await createNote();
    const importFile = vi.spyOn(repository, 'importFile');

    await expect(
      writer(repository).callTool('import_file', {
        path: '/Users/me/notes.docx',
      }),
    ).rejects.toThrow('Not a file type Myelin can import');
    expect(importFile).not.toHaveBeenCalled();
  });

  it('embeds a PDF read from the path under its file name', async () => {
    const { repository, noteId } = await createNote();
    vi.mocked(getPdfPageSizes).mockResolvedValueOnce([
      { w: 612, h: 792 },
      { w: 612, h: 792 },
    ]);
    const service = writer(repository, async () => new Uint8Array([9, 9]));

    await expect(
      service.callTool('create_pdf', {
        noteId,
        path: '/Users/me/papers/Attention.pdf',
        x: -700,
        y: 0,
      }),
    ).resolves.toMatchObject({
      element: {
        kind: 'pdf',
        fileName: 'Attention.pdf',
        pageCount: 2,
        byteLength: 2,
        bounds: { x: -700, y: 0, width: 612 },
      },
    });
  });
  it('anchors elements to the start of the page frame block holding the text, keeping their layout', async () => {
    const { repository, noteId } = await createNote();
    const session = await repository.openSession(noteId);
    const frameId = await addMarkdownPage(
      session.document,
      'Intro\n\nSecond paragraph\n\nThird',
      { offsetX: 1000 },
    );
    await session.save();
    await session.close();
    const service = writer(repository);
    const first = (await service.callTool('create_canvas_text', {
      noteId,
      text: 'A',
      x: 1100,
      y: 50,
    })) as McpElementWriteResult;
    const second = (await service.callTool('create_canvas_text', {
      noteId,
      text: 'B',
      x: 1200,
      y: 80,
    })) as McpElementWriteResult;

    await service.callTool('anchor_elements', {
      noteId,
      targetId: frameId,
      elementIds: [first.element.id, second.element.id],
      text: 'Second',
    });

    await withMcpNote(repository, noteId, ({ document }) => {
      const slots = document.slots(frameId);
      expect(slots.map((slot) => [slot.id, slot.node])).toEqual([
        [first.element.id, 1],
        [second.element.id, 1],
      ]);
      expect(slots[1].gap! - slots[0].gap!).toBeCloseTo(30);
      const [a, b] = [first, second].map(({ element }) =>
        getMcpElementBounds(findElement(document, element.id)),
      );
      expect([a.x, b.x, b.y - a.y]).toEqual([1100, 1200, 30]);
    });
  });

  it("pins an element to the PDF page under it in the PDF's unscaled units", async () => {
    const { repository, noteId } = await createNote();
    vi.mocked(getPdfPageSizes).mockResolvedValueOnce([
      { w: 600, h: 800 },
      { w: 600, h: 800 },
    ]);
    const service = writer(repository, async () => new Uint8Array([1]));
    const pdf = (await service.callTool('create_pdf', {
      noteId,
      path: '/Users/me/paper.pdf',
      x: 0,
      y: 0,
    })) as McpElementWriteResult;
    await service.callTool('update_element', {
      noteId,
      elementId: pdf.element.id,
      width: 300,
    });
    // At half scale page 2 starts at y = (800 + 40) / 2.
    const label = (await service.callTool('create_canvas_text', {
      noteId,
      text: 'Note',
      x: 50,
      y: 520,
    })) as McpElementWriteResult;

    await service.callTool('anchor_elements', {
      noteId,
      targetId: pdf.element.id,
      elementIds: [label.element.id],
    });

    await withMcpNote(repository, noteId, ({ document }) => {
      const element = findElement(document, label.element.id);
      expect(element.get('pageAnchor')).toEqual({
        kind: 'stored',
        frameId: pdf.element.id,
        page: 1,
      });
      expect(getMcpElementBounds(element)).toMatchObject({ x: 50, y: 520 });
    });
  });

  it('rejects anchoring to an element that is not a page frame or PDF', async () => {
    const { repository, noteId } = await createNote();
    const service = writer(repository);
    const created: McpElementWriteResult[] = [];
    for (const text of ['A', 'B']) {
      created.push(
        (await service.callTool('create_canvas_text', {
          noteId,
          text,
          x: 0,
          y: 0,
        })) as McpElementWriteResult,
      );
    }
    const [a, b] = created;

    await expect(
      service.callTool('anchor_elements', {
        noteId,
        targetId: a.element.id,
        elementIds: [b.element.id],
      }),
    ).rejects.toThrow('is not a page frame or PDF');
  });

  describe('widgets', () => {
    const html =
      '<title>Counter</title><button>Count</button><script>myelin.getState()</script>';
    const check: WidgetCheck = {
      errors: ['ReferenceError: x is not defined'],
      logs: [],
      contentHeight: 40,
      text: 'Count',
      warnings: [],
    };

    function widgetWriter(
      repository: TestRepository,
      readPathArgument?: () => Promise<Uint8Array>,
    ) {
      const probeWidget = vi.fn(async (_input: WidgetProbeInput) => check);
      const service = new McpToolService({
        repository,
        allowDirectWrites: () => true,
        readPathArgument,
        probeWidget,
      });
      return { service, probeWidget };
    }

    it('creates a widget that read_note lists without its HTML and read_element reads in full', async () => {
      const { repository, noteId } = await createNote();
      const { service, probeWidget } = widgetWriter(repository);

      const created = (await service.callTool('create_widget', {
        noteId,
        html,
        x: 100,
        y: 200,
        width: 500,
      })) as McpElementWriteResult;

      expect(created.widgetCheck).toEqual(check);
      expect(probeWidget).toHaveBeenCalledWith({
        html,
        state: null,
        width: 500,
        height: null,
      });
      expect(created.element).toMatchObject({
        kind: 'widget',
        bounds: { x: 100, y: 200, width: 500 },
      });
      const note = (await service.callTool('read_note', { noteId })) as {
        elements: Record<string, unknown>[];
      };
      const listed = note.elements.find((e) => e.id === created.element.id);
      expect(listed).toMatchObject({
        kind: 'widget',
        title: 'Counter',
        reader: 'read_element',
      });
      expect(JSON.stringify(listed)).not.toContain('<button>');
      await expect(
        service.callTool('read_element', {
          noteId,
          elementId: created.element.id,
        }),
      ).resolves.toMatchObject({ html, state: null, autoHeight: true });
    });

    it('writes state, and checks new HTML against the stored state', async () => {
      const { repository, noteId } = await createNote();
      const { service, probeWidget } = widgetWriter(repository);
      const created = (await service.callTool('create_widget', {
        noteId,
        html,
        x: 0,
        y: 0,
      })) as McpElementWriteResult;
      const elementId = created.element.id;

      const stateOnly = (await service.callTool('update_element', {
        noteId,
        elementId,
        state: { count: 3 },
      })) as McpElementWriteResult;
      expect(stateOnly.widgetCheck).toBeUndefined();
      await expect(
        service.callTool('read_element', { noteId, elementId }),
      ).resolves.toMatchObject({ state: { count: 3 } });

      await service.callTool('update_element', {
        noteId,
        elementId,
        html: '<p>v2</p>',
      });
      expect(probeWidget).toHaveBeenLastCalledWith({
        html: '<p>v2</p>',
        state: '{"count":3}',
        width: 640,
        height: null,
      });
      await expect(
        service.callTool('read_element', { noteId, elementId }),
      ).resolves.toMatchObject({ html: '<p>v2</p>', state: { count: 3 } });
    });

    it('applies htmlEdits to the stored HTML, all or nothing, and checks the result', async () => {
      const { repository, noteId } = await createNote();
      const { service, probeWidget } = widgetWriter(repository);
      const created = (await service.callTool('create_widget', {
        noteId,
        html,
        x: 0,
        y: 0,
      })) as McpElementWriteResult;
      const elementId = created.element.id;

      await expect(
        service.callTool('update_element', {
          noteId,
          elementId,
          htmlEdits: [
            { oldText: '<button>Count', newText: '<button>Tally' },
            { oldText: 'missing', newText: 'x' },
          ],
        }),
      ).rejects.toThrow('htmlEdits[1].oldText was not found');
      await expect(
        service.callTool('update_element', {
          noteId,
          elementId,
          htmlEdits: [{ oldText: 'Count', newText: 'Tally' }],
        }),
      ).rejects.toThrow('matches more than once');
      await expect(
        service.callTool('read_element', { noteId, elementId }),
      ).resolves.toMatchObject({ html });

      const edited = (await service.callTool('update_element', {
        noteId,
        elementId,
        height: 300,
        htmlEdits: [
          { oldText: '<button>Count', newText: '<button>Add' },
          { oldText: '<title>Counter', newText: '<title>Adder' },
        ],
      })) as McpElementWriteResult;
      const expected =
        '<title>Adder</title><button>Add</button><script>myelin.getState()</script>';
      expect(edited.widgetCheck).toEqual(check);
      expect(probeWidget).toHaveBeenLastCalledWith({
        html: expected,
        state: null,
        width: 640,
        height: 300,
      });
      await expect(
        service.callTool('read_element', { noteId, elementId }),
      ).resolves.toMatchObject({ html: expected, title: 'Adder' });
    });

    it('creates a widget from an HTML file named by path', async () => {
      const { repository, noteId } = await createNote();
      const fileHtml = '<p>Café</p>';
      const { service } = widgetWriter(repository, async () =>
        new TextEncoder().encode(fileHtml),
      );

      const created = (await service.callTool('create_widget', {
        noteId,
        path: '/tmp/widget.html',
        x: 0,
        y: 0,
      })) as McpElementWriteResult;

      await expect(
        service.callTool('read_element', {
          noteId,
          elementId: created.element.id,
        }),
      ).resolves.toMatchObject({ html: fileHtml });
    });

    it('rejects path on a non-widget element without reading the file', async () => {
      const { repository, noteId } = await createNote();
      const readPathArgument = vi.fn(async () => new Uint8Array());
      const { service } = widgetWriter(repository, readPathArgument);
      const text = (await service.callTool('create_canvas_text', {
        noteId,
        text: 'Hello',
        x: 0,
        y: 0,
      })) as McpElementWriteResult;

      await expect(
        service.callTool('update_element', {
          noteId,
          elementId: text.element.id,
          path: '/tmp/widget.html',
        }),
      ).rejects.toThrow('path only applies to widget elements');
      expect(readPathArgument).not.toHaveBeenCalled();
    });

    it('rejects oversized HTML and state without writing', async () => {
      const { repository, noteId } = await createNote();
      const { service, probeWidget } = widgetWriter(repository);
      const created = (await service.callTool('create_widget', {
        noteId,
        html,
        x: 0,
        y: 0,
      })) as McpElementWriteResult;
      probeWidget.mockClear();
      const elementId = created.element.id;

      await expect(
        service.callTool('create_widget', {
          noteId,
          html: 'x'.repeat(256 * 1024 + 1),
          x: 0,
          y: 0,
        }),
      ).rejects.toThrow('limit is 256 KiB');
      await expect(
        service.callTool('update_element', {
          noteId,
          elementId,
          html: '<p>new</p>',
          state: { blob: 'x'.repeat(64 * 1024) },
        }),
      ).rejects.toThrow('over 64 KiB');

      expect(probeWidget).not.toHaveBeenCalled();
      await withMcpNote(repository, noteId, ({ document }) => {
        const widgets = document.elements.filter(
          ({ type }) => type === ElementType.WIDGET,
        );
        expect(widgets.map((widget) => widget.get('html'))).toEqual([html]);
      });
    });
  });
});
