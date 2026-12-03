import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import '@/modules/i18n';
import { PRIORITIES, PriorityIcon, priorityOrder } from '@/modules/linear-tasks/utils/priority';

test('Linear priority labels and order put urgent first and none last', () => {
  expect([...PRIORITIES].sort((a, b) => priorityOrder(a) - priorityOrder(b))).toEqual([
    1, 2, 3, 4, 0,
  ]);
  for (const [value, label] of [
    [1, 'Urgent'],
    [2, 'High'],
    [3, 'Medium'],
    [4, 'Low'],
    [0, 'No priority'],
  ] as const) {
    const { unmount } = render(<PriorityIcon priority={value} />);
    expect(screen.getByLabelText(label)).toBeDefined();
    unmount();
  }
});
