import { describe, expect, it, vi } from 'vitest';
import { ElementType } from '@myelin/editor/elements/element-type';
import { PageFrameElement } from '@myelin/editor/elements/page-frame-element';
import {
  docFromJson,
  docFromText,
} from '@myelin/editor/elements/text/rich-text';
import { rewritePage } from '@myelin/editor/page-frame/markdown/import';
import { schema } from '@myelin/editor/page-frame/pm/schema';
import { buildCanvas, withSavedCanvas } from '@/lib/sync/open-canvas';
import { noteJson } from '@/pages/library/export/workspace-json';
import { importTemplateFile } from '@/pages/library/import/template';
import { TestRepository } from '@/test/test-repository';
import {
  createCanvasFromTemplate,
  fillTemplateFields,
  saveAsTemplate,
} from './templates';

vi.mock('@tauri-apps/api/core', () => ({
  convertFileSrc: (path: string) => path,
  isTauri: () => false,
  invoke: vi.fn(),
}));

async function createStyledCanvas(
  repository: TestRepository,
  name: string,
): Promise<string> {
  const bytes = await buildCanvas(repository, (document) => {
    document.canvasStyle.set({ pattern: 'dots', patternColor: '#112233' });
  });
  return repository.createFile(name, 'myelin', null, bytes);
}

const styleOf = (repository: TestRepository, id: string) =>
  withSavedCanvas(repository, id, ({ document }) => document.canvasStyle.own);

describe('templates', () => {
  it('converts a template from before version 1 when a note is made from it', async () => {
    const repository = new TestRepository('repositories/old-template');
    const converted = await buildCanvas(repository, (document) => {
      document.canvasStyle.set({ pattern: 'dots', patternColor: '#112233' });
    });
    // The test repository reads every canvas, so only the type says that this one is old.
    const old = await buildCanvas(repository, () => {});
    const templateId = await repository.createFile(
      'Old',
      'mcanvas',
      await repository.ensureTemplatesRoot(),
      old,
    );
    const convert = vi
      .spyOn(repository, 'convertLegacyCanvas')
      .mockResolvedValue(converted);

    const id = await createCanvasFromTemplate(
      repository,
      'New',
      null,
      templateId,
    );

    expect(convert).toHaveBeenCalledWith(old);
    expect((await styleOf(repository, id))?.patternColor).toBe('#112233');
  });

  it('keeps templates out of listings, recents and search, and copies the canvas style into new canvases', async () => {
    const repository = new TestRepository('repositories/templates');
    const canvasId = await createStyledCanvas(repository, 'Weekly review');
    const canvas = (await repository.getNode(canvasId))!;
    if (canvas.type !== 'file') {
      throw new Error('expected a file');
    }

    await saveAsTemplate(repository, canvas);

    const [templateNode] = await repository.listTemplates();
    await repository.setTags(templateNode.id, ['weekly', 'review']);
    expect(templateNode.name).toBe('Weekly review');
    const [folders, files] = await repository.listDirectory(null);
    expect(folders).toEqual([]);
    expect(files.map((file) => file.id)).toEqual([canvasId]);
    expect((await repository.getRecentFiles(10)).map((n) => n.id)).toEqual([
      canvasId,
    ]);
    const hits = await repository.searchNodes('Weekly');
    expect(hits.map((hit) => hit.node.id)).toEqual([canvasId]);

    const createdId = await createCanvasFromTemplate(
      repository,
      'From template',
      null,
      templateNode.id,
    );
    expect(await styleOf(repository, createdId)).toMatchObject({
      pattern: 'dots',
      patternColor: '#112233',
    });
    expect((await repository.getNode(createdId))?.tags).toEqual([
      'weekly',
      'review',
    ]);
  });

  it('round-trips a template file into the templates folder with its style', async () => {
    const repository = new TestRepository('repositories/template-import');
    const canvasId = await createStyledCanvas(repository, 'Meeting notes');
    const canvas = (await repository.getNode(canvasId))!;
    if (canvas.type !== 'file') {
      throw new Error('expected a file');
    }
    const text = await noteJson(repository, canvas);

    const importedId = await importTemplateFile({
      file: new File([text], 'whatever.myelin-template'),
      repository,
    });

    const [template] = await repository.listTemplates();
    expect(template).toMatchObject({ id: importedId, name: 'Meeting notes' });
    expect(await styleOf(repository, importedId)).toMatchObject({
      pattern: 'dots',
      patternColor: '#112233',
    });
  });
});

describe('fillTemplateFields', () => {
  it('fills tokens in text boxes and page frames with the final name, keeping formatting and the template intact', async () => {
    const repository = new TestRepository('repositories/template-fields');
    const page = schema.node('doc', null, [
      schema.node('heading', { level: 1 }, [
        schema.text('{title}', [schema.marks.bold.create()]),
      ]),
      schema.node('paragraph', null, [schema.text('Price: {cost}')]),
    ]);
    const textId = crypto.randomUUID();
    const pageId = crypto.randomUUID();
    const bytes = await buildCanvas(repository, (document) => {
      const text = '{title} – {weekday} ({folder})';
      document.add(ElementType.TEXT, textId, {
        text,
        richText: docFromText(text).toJSON(),
      });
      document.add(
        ElementType.PAGE_FRAME,
        pageId,
        new PageFrameElement(pageId).initialFields(),
      );
      rewritePage(document, pageId, page);
    });
    const rootId = await repository.ensureTemplatesRoot();
    const templateId = await repository.createFile(
      'Meeting',
      'myelin',
      rootId,
      bytes,
    );

    const folderId = await repository.createFolder('{title} Work', null);
    const createdId = await createCanvasFromTemplate(
      repository,
      'Untitled canvas',
      folderId,
      templateId,
    );
    await repository.renameNode(createdId, 'Standup $& notes');
    await fillTemplateFields(
      repository,
      createdId,
      'en-US',
      new Date(2026, 6, 10),
    );
    // Inside the templates folder tokens must survive.
    await fillTemplateFields(repository, templateId, 'en-US');

    const read = (id: string) =>
      withSavedCanvas(repository, id, ({ document }) => {
        const text = document.record(textId)!;
        return {
          text: text.get('text'),
          richText: docFromJson(text.get('richText'), '').textContent,
          page: document.page(pageId).doc,
        };
      });
    const created = await read(createdId);
    expect(created.text).toBe('Standup $& notes – Friday ({title} Work)');
    expect(created.richText).toBe('Standup $& notes – Friday ({title} Work)');
    expect(created.page.child(0).textContent).toBe('Standup $& notes');
    expect(created.page.child(0).firstChild!.marks[0].type.name).toBe('bold');
    expect(created.page.child(1).textContent).toBe('Price: {cost}');

    const template = await read(templateId);
    expect(template.text).toBe('{title} – {weekday} ({folder})');
    expect(template.page.child(0).textContent).toBe('{title}');
  });
});
