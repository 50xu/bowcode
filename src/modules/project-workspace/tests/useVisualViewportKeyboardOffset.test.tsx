import { render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { useVisualViewportKeyboardOffset } from '@/modules/project-workspace/hooks/useVisualViewportKeyboardOffset';

function Probe() { useVisualViewportKeyboardOffset(); return null; }

afterEach(() => { vi.unstubAllGlobals(); document.documentElement.classList.remove('keyboard-open'); });

it('marks the document while the visual viewport is covered by the keyboard', () => {
  const viewport = new EventTarget();
  Object.assign(viewport, { height: window.innerHeight - 200, offsetTop: 0 });
  vi.stubGlobal('visualViewport', viewport);
  const view = render(<Probe />);
  expect(document.documentElement.classList.contains('keyboard-open')).toBe(true);
  Object.assign(viewport, { height: window.innerHeight, offsetTop: 0 });
  viewport.dispatchEvent(new Event('scroll'));
  expect(document.documentElement.classList.contains('keyboard-open')).toBe(false);
  Object.assign(viewport, { height: window.innerHeight - 200 });
  viewport.dispatchEvent(new Event('scroll'));
  view.unmount();
  expect(document.documentElement.classList.contains('keyboard-open')).toBe(false);
});
