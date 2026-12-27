import type { PropsWithChildren } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { I18nProvider } from '@myelin/editor/i18n';
import { RepositoryConversionGate } from './conversion-gate';
import {
  RepositoryContext,
  type RepositoryContextValue,
  type RepositoryStatus,
} from './repo-context';

// The real dialog portals into a document, which these Node tests do not have.
vi.mock('@/components/ui/dialog', () => {
  const passthrough = ({ children }: PropsWithChildren) => (
    <div>{children}</div>
  );
  return {
    Dialog: passthrough,
    DialogContent: passthrough,
    DialogDescription: passthrough,
    DialogHeader: passthrough,
    DialogTitle: passthrough,
  };
});

function render(patch: Partial<RepositoryStatus>): string {
  const status = {
    initializing: false,
    legacyNotes: 0,
    conversion: null,
    unconvertedNotes: {},
    ...patch,
  } as RepositoryStatus;
  return renderToStaticMarkup(
    <I18nProvider locale="en">
      <RepositoryContext.Provider
        value={{ status } as unknown as RepositoryContextValue}
      >
        <RepositoryConversionGate />
      </RepositoryContext.Provider>
    </I18nProvider>,
  );
}

it('asks before converting, and only a library that has old notes', () => {
  expect(render({})).toBe('');
  // Refused notes were already named; asking again on every start would not change them.
  expect(render({ unconvertedNotes: { a: 'damaged' } })).toBe('');
  expect(render({ legacyNotes: 3 })).toContain('Convert notes');
});

it('shows a conversion that started before the page was reloaded', () => {
  const html = render({
    legacyNotes: 3,
    conversion: { completed: 1, total: 3 },
  });
  expect(html).toContain('1 of 3 notes');
  expect(html).not.toContain('Convert notes');
});
