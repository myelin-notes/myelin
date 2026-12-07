import { beforeEach, describe, expect, it, vi } from 'vitest';
import { YDocManager } from '@myelin/editor/ydoc-manager';
import type { HandwritingStroke } from '@/platform/tauri/handwriting';
import { TestRepository } from '@/test/test-repository';
import { McpToolService } from './tools';
import type { McpNoteReadModel, McpStrokeGroupSummary } from './types';

const recognizeHandwriting =
  vi.fn<(blocks: HandwritingStroke[][]) => Promise<string[]>>();
vi.mock('@/platform/tauri/handwriting', () => ({
  recognizeHandwriting: (blocks: HandwritingStroke[][]) =>
    recognizeHandwriting(blocks),
}));

let repositoryCounter = 0;

async function noteWithInk() {
  repositoryCounter += 1;
  const repository = new TestRepository(
    `repositories/mcp-handwriting-${repositoryCounter}`,
  );
  await repository.initialize();
  const noteId = await repository.createFile(
    'Ink Note',
    'mcanvas',
    null,
    new YDocManager().encodeState(),
  );
  const service = new McpToolService({
    repository,
    allowDirectWrites: () => true,
  });
  // Two letters side by side, and a mark far below them.
  await service.callTool('create_strokes', {
    noteId,
    x: 100,
    y: 100,
    strokes: [{ points: '0,0 0,20' }, { points: '10,0 10,20' }],
  });
  await service.callTool('create_strokes', {
    noteId,
    x: 100,
    y: 1000,
    strokes: [{ points: '0,0 40,0' }],
  });
  return { service, noteId };
}

async function strokeGroup(
  service: McpToolService,
  noteId: string,
): Promise<McpStrokeGroupSummary> {
  const note = (await service.callTool('read_note', {
    noteId,
  })) as McpNoteReadModel;
  return note.elements.find(
    (element): element is McpStrokeGroupSummary =>
      element.kind === 'stroke-group',
  )!;
}

describe('read_note handwriting', () => {
  beforeEach(() => {
    recognizeHandwriting.mockReset();
  });

  it('reports each cluster of ink as recognized text', async () => {
    const { service, noteId } = await noteWithInk();
    recognizeHandwriting
      .mockResolvedValueOnce(['hi'])
      .mockResolvedValueOnce(['']);

    const group = await strokeGroup(service, noteId);

    expect(group.count).toBe(3);
    expect(group.blocks?.map((block) => block.text)).toEqual(['hi', '']);
    expect(group.blocks?.[0].bounds.y).toBeLessThan(200);
    expect(group.blocks?.[1].bounds.y).toBeGreaterThan(900);
  });

  it('reports no blocks when this device cannot recognize handwriting', async () => {
    const { service, noteId } = await noteWithInk();
    recognizeHandwriting.mockRejectedValue(new Error('unavailable'));

    const group = await strokeGroup(service, noteId);

    expect(group.blocks).toBeNull();
  });
});
