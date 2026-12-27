import { useEffect, useState } from 'react';
import { useRepository } from '@/lib/sync';

/** Names notes with what is wrong with each. `problems` is keyed by note id. */
export function NoteProblems({
  problems,
}: {
  problems: Readonly<Record<string, string>>;
}) {
  const repository = useRepository();
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  const ids = Object.keys(problems).join('\n');

  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      ids.split('\n').map(async (id) => {
        const node = await repository.getNode(id).catch(() => null);
        return [id, node?.name ?? id] as const;
      }),
    ).then((entries) => {
      if (!cancelled) {
        setNames(new Map(entries));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [repository, ids]);

  return (
    <ul className="grid max-h-48 gap-2 overflow-y-auto text-xs">
      {Object.entries(problems).map(([id, problem]) => (
        <li key={id}>
          <p className="wrap-anywhere font-medium text-text-primary">
            {names.get(id) ?? '…'}
          </p>
          <p className="wrap-anywhere text-text-muted">{problem}</p>
        </li>
      ))}
    </ul>
  );
}
