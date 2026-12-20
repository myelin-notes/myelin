import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WidgetStateSync } from './state-sync';

describe('WidgetStateSync', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setup() {
    const write = vi.fn();
    const push = vi.fn();
    return { sync: new WidgetStateSync(write, push), write, push };
  }

  it('coalesces a burst of frame writes into one write of the last value', () => {
    const { sync, write } = setup();
    for (let i = 0; i < 60; i++) {
      sync.setFromFrame(`{"value":${i}}`);
      vi.advanceTimersByTime(16);
    }
    expect(write).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1000);
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith('{"value":59}');
  });

  it('does not push its own write back to the frame', () => {
    const { sync, write, push } = setup();
    write.mockImplementation((state) => sync.setFromStore(state));
    sync.setFromFrame('{"a":1}');
    vi.runAllTimers();

    expect(write).toHaveBeenCalledOnce();
    expect(push).not.toHaveBeenCalled();
  });

  it('lets a remote change win over a pending frame write', () => {
    const { sync, write, push } = setup();
    sync.setFromFrame('{"local":true}');
    sync.setFromStore('{"remote":true}');
    vi.runAllTimers();

    expect(push).toHaveBeenCalledWith('{"remote":true}');
    expect(write).not.toHaveBeenCalled();
    expect(sync.value).toBe('{"remote":true}');
  });

  it('writes a pending value immediately on flush, and only once', () => {
    const { sync, write } = setup();
    sync.setFromFrame('{"a":1}');
    sync.flush();
    sync.flush();
    vi.runAllTimers();

    expect(write).toHaveBeenCalledOnce();
    expect(write).toHaveBeenCalledWith('{"a":1}');
  });
});
