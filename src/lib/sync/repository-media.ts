import {
  type MediaSource,
  mediaDigest,
} from '@myelin/editor/canvas-core/media';
import type { NativeRepository } from './repo/native';

export type MediaTarget = Pick<NativeRepository, 'storeMedia' | 'loadMedia'>;

/** The media of one open canvas, kept in the repository's files. */
export class RepositoryMedia implements MediaSource {
  private readonly known = new Map<string, Uint8Array>();
  private readonly unstored = new Set<string>();
  private readonly loading = new Map<string, Promise<Uint8Array | null>>();
  private readonly awaited = new Map<string, (() => void)[]>();
  private storing: Promise<void> | null = null;

  constructor(private readonly target: MediaTarget) {}

  get(digest: string): Uint8Array | undefined {
    return this.known.get(digest);
  }

  put(bytes: Uint8Array): string {
    const digest = mediaDigest(bytes);
    if (!this.known.has(digest)) {
      this.known.set(digest, bytes);
      this.unstored.add(digest);
    }
    return digest;
  }

  async load(digest: string): Promise<Uint8Array | null> {
    const known = this.known.get(digest);
    if (known) {
      return known;
    }
    let bytes = this.loading.get(digest);
    if (!bytes) {
      bytes = this.target
        .loadMedia(digest)
        .then((loaded) => {
          if (loaded) {
            this.known.set(digest, loaded);
          }
          return loaded;
        })
        .finally(() => this.loading.delete(digest));
      this.loading.set(digest, bytes);
    }
    return bytes;
  }

  /** Resolves once the elements have the media that is on this device. */
  async loaded(): Promise<void> {
    while (this.loading.size > 0) {
      await Promise.allSettled(this.loading.values());
      // The elements take it over only after those promises resolve.
      await new Promise((resolve) => setTimeout(resolve));
    }
  }

  onArrival(digest: string, listener: () => void): void {
    this.awaited.set(digest, [...(this.awaited.get(digest) ?? []), listener]);
  }

  /** Looks again for what was missing. */
  async retryMissing(): Promise<void> {
    for (const digest of [...this.awaited.keys()]) {
      if (await this.load(digest)) {
        const listeners = this.awaited.get(digest) ?? [];
        this.awaited.delete(digest);
        for (const listener of listeners) {
          listener();
        }
      }
    }
  }

  /**
   * Resolves once everything put so far is on disk, which must come before the document that refers to
   * it. After a failure the next call tries again.
   */
  async stored(): Promise<void> {
    while (this.unstored.size > 0) {
      this.storing ??= this.store().finally(() => {
        this.storing = null;
      });
      await this.storing;
    }
  }

  private async store(): Promise<void> {
    for (const digest of [...this.unstored]) {
      await this.target.storeMedia(this.known.get(digest) as Uint8Array);
      this.unstored.delete(digest);
    }
  }
}
