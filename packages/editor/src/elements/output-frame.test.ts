import { describe, expect, it } from 'vitest';
import { parseFrameMessage } from './output-frame';

describe('parseFrameMessage', () => {
  it('rejects widget state that is not JSON, which would break the widget on every reload', () => {
    expect(parseFrameMessage({ type: 'setState', state: '{' })).toBeNull();
    expect(parseFrameMessage({ type: 'setState', state: '{"a":1}' })).toEqual({
      type: 'setState',
      state: '{"a":1}',
    });
  });
});
