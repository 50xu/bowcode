import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { Dialog, DialogContent, DialogTitle } from '@/shared/ui';

test('Dialog requests close on backdrop and Escape', () => {
  const onOpenChange = vi.fn();
  render(
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Example</DialogTitle>
        <button>Inside</button>
      </DialogContent>
    </Dialog>,
  );
  fireEvent.click(screen.getByRole('dialog').previousElementSibling!);
  expect(onOpenChange).toHaveBeenCalledWith(false);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(onOpenChange).toHaveBeenCalledTimes(2);
});
