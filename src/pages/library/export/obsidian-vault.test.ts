import { expect, it, vi } from 'vitest';
import { ElementType } from '@myelin/editor/elements/element-type';
import { rewritePage } from '@myelin/editor/page-frame/markdown/import';
import { schema } from '@myelin/editor/page-frame/pm/schema';
import { invoke } from '@tauri-apps/api/core';
import { createBlankCanvasFile } from '@/lib/note/create';
import { withSavedCanvas } from '@/lib/sync/open-canvas';
import { TestRepository } from '@/test/test-repository';
import { exportObsidianVault } from './obsidian-vault';
import type { VaultFileEntry } from './workspace-plan';

vi.mock('@tauri-apps/api/core', () => ({
  convertFileSrc: (path: string) => path,
  isTauri: () => false,
  invoke: vi.fn(async () => '/exports/Vault'),
}));

const PICTURE = 'data:image/png;base64,iVBORw0KGgoAAAA=';

it('exports pages with their pictures inside, and names the notes it cannot open', async () => {
  const repository = new TestRepository('repositories/vault-export');
  const good = await createBlankCanvasFile(repository, 'Good', null);
  const bad = await createBlankCanvasFile(repository, 'Bad', null);
  await withSavedCanvas(repository, good, async ({ document, media }) => {
    const page = document.elements.find(
      (element) => element.type === ElementType.PAGE_FRAME,
    )!;
    rewritePage(
      document,
      page.id,
      schema.node('doc', null, [
        schema.node('figure', { src: PICTURE, alt: 'cat' }),
      ]),
    );
    await media.stored();
    await repository.persistDocumentUpdate(good, document.takeUpdate()!);
  });
  const load = repository.loadDocument.bind(repository);
  vi.spyOn(repository, 'loadDocument').mockImplementation((id) =>
    id === bad ? Promise.reject(new Error('damaged')) : load(id),
  );

  const result = await exportObsidianVault({
    repository,
    destDir: { kind: 'native', path: '/exports' },
    vaultName: 'Vault',
  });

  expect(result).toMatchObject({ notesExported: 1, unreadable: ['Bad'] });
  const [, args] = vi.mocked(invoke).mock.lastCall!;
  const { files } = (args as { request: { files: VaultFileEntry[] } }).request;
  expect(files).toHaveLength(1);
  expect(files[0]).toMatchObject({
    text: expect.stringContaining(`![cat](${PICTURE})`),
  });
});
