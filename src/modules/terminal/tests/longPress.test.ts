import { describe, expect, it } from 'vitest';

import { longPress } from '@/modules/terminal/utils/longPress';

describe('touch long press', () => {
  const start = { x: 100, y: 200 };
  it('waits for 450 ms and permits small finger movement', () => {
    expect(longPress(start, start, 449)).toBe('wait');
    expect(longPress(start, { x: 106, y: 208 }, 450)).toBe('trigger');
  });
  it('cancels movement over 10 px, including diagonal movement', () => {
    expect(longPress(start, { x: 100, y: 211 }, 100)).toBe('cancel');
    expect(longPress(start, { x: 108, y: 208 }, 500)).toBe('cancel');
  });
  it('cancels when another finger appears or the touch ends', () => {
    expect(longPress(start, start, 450, 2)).toBe('cancel');
    expect(longPress(start, start, 450, 0)).toBe('cancel');
  });
});
