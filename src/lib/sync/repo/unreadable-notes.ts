/** An edit across notes changed nothing, because these cannot be read. */
export class UnreadableNotesError extends Error {
  public constructor(public readonly names: readonly string[]) {
    super(
      `Nothing was changed. These notes can't be read: ${names.join(', ')}`,
    );
    this.name = 'UnreadableNotesError';
  }
}
