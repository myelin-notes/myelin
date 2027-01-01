// Each stored write is an IPC call, a journal file and a gossip message, so a slider dragged at 60Hz
// must not write per frame.
const STATE_WRITE_DELAY_MS = 300;

/**
 * A widget's state between its frame and the document. Frame writes are coalesced into one
 * trailing write; a stored value is pushed to the frame unless it is our own write echoing back.
 */
export class WidgetStateSync {
  /** JSON string as stored, or null when the widget has never saved state. */
  public value: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly write: (state: string | null) => void,
    private readonly pushToFrame: (state: string | null) => void,
  ) {}

  /** The frame saved `state`; the latest value reaches the document once writes pause. */
  public setFromFrame(state: string): void {
    this.value = state;
    this.cancel();
    this.timer = setTimeout(() => this.flush(), STATE_WRITE_DELAY_MS);
  }

  /** The stored value changed, locally or remotely. */
  public setFromStore(state: string | null): void {
    if (state === this.value) {
      return;
    }
    // Last writer wins: a remote change supersedes a frame write still waiting on the timer.
    this.cancel();
    this.value = state;
    this.pushToFrame(state);
  }

  /** Writes a pending frame value now; safe to call when nothing is pending. */
  public flush(): void {
    if (this.timer === null) {
      return;
    }
    this.cancel();
    this.write(this.value);
  }

  private cancel(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
