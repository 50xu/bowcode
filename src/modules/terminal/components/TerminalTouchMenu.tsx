import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import { longPress } from '@/modules/terminal/utils/longPress';

type Props = {
  containerRef: RefObject<HTMLDivElement | null>;
  active: boolean;
  hasSelection: () => boolean;
  requestPaste: () => void;
  copy: () => void;
};

/** Used by TerminalSession to expose clipboard actions for touch input. */
export function TerminalTouchMenu({ containerRef, active, hasSelection, requestPaste, copy }: Props) {
  const { t } = useTranslation('common');
  const menuRef = useRef<HTMLDivElement>(null);
  // Retain the held touch location and selection availability while the bubble is open.
  const [menu, setMenu] = useState<{ x: number; y: number; canCopy: boolean } | null>(null);

  useEffect(() => {
    if (!active) return;
    let gesture: { x: number; y: number; started: number; identifier: number } | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cancel = () => { clearTimeout(timer); gesture = null; };
    const dismiss = () => { cancel(); setMenu(null); };
    const outside = (event: Event) => {
      if (!menuRef.current?.contains(event.target as Node)) dismiss();
    };
    const start = (event: TouchEvent) => {
      // Observe every touch, including a second finger landing outside the terminal.
      cancel();
      if (event.touches.length !== 1 || !containerRef.current?.contains(event.target as Node)) return;
      const touch = event.touches[0];
      gesture = { x: touch.clientX, y: touch.clientY, started: performance.now(), identifier: touch.identifier };
      timer = setTimeout(() => {
        if (gesture && longPress(gesture, gesture, performance.now() - gesture.started) === 'trigger') {
          setMenu({ x: gesture.x, y: gesture.y, canCopy: hasSelection() });
        }
      }, 450);
    };
    const move = (event: TouchEvent) => {
      if (!gesture) return;
      const touch = Array.from(event.touches).find((item) => item.identifier === gesture?.identifier);
      if (!touch || longPress(gesture, { x: touch.clientX, y: touch.clientY }, performance.now() - gesture.started, event.touches.length) === 'cancel') dismiss();
    };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') dismiss(); };
    // Passive observation leaves native scrolling and xterm tap-to-focus untouched.
    document.addEventListener('touchstart', outside, { passive: true, capture: true });
    document.addEventListener('touchstart', start, { passive: true, capture: true });
    document.addEventListener('touchmove', move, { passive: true, capture: true });
    document.addEventListener('touchend', cancel, true);
    document.addEventListener('touchcancel', dismiss, true);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('scroll', dismiss, true);
    document.addEventListener('keydown', escape);
    window.addEventListener('resize', dismiss);
    return () => {
      cancel();
      document.removeEventListener('touchstart', outside, true);
      document.removeEventListener('touchstart', start, true);
      document.removeEventListener('touchmove', move, true);
      document.removeEventListener('touchend', cancel, true);
      document.removeEventListener('touchcancel', dismiss, true);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('scroll', dismiss, true);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('resize', dismiss);
      setMenu(null);
    };
  }, [active, containerRef, hasSelection]);

  useLayoutEffect(() => {
    const host = containerRef.current;
    const bubble = menuRef.current;
    if (!menu || !host || !bubble) return;
    const bounds = host.getBoundingClientRect();
    bubble.style.maxWidth = `${bounds.width}px`;
    bubble.style.maxHeight = `${bounds.height}px`;
    const size = bubble.getBoundingClientRect();
    bubble.style.left = `${Math.max(bounds.left, Math.min(menu.x - size.width / 2, bounds.right - size.width))}px`;
    bubble.style.top = `${Math.max(bounds.top, Math.min(menu.y - size.height - 16, bounds.bottom - size.height))}px`;
  }, [menu, containerRef]);

  if (!active || !menu) return null;
  return (
    <div ref={menuRef} className="fixed z-40 flex overflow-auto rounded-lg border border-[#262B40] bg-[#0F1222] p-1 text-sm text-[#E6E9F0] shadow-xl">
      <button type="button" className="min-h-9 rounded px-3 text-[#4FD1C5] active:bg-[#262B40]" onClick={() => { requestPaste(); setMenu(null); }}>{t('terminal.paste')}</button>
      {menu.canCopy && <button type="button" className="min-h-9 rounded px-3 active:bg-[#262B40]" onClick={() => { copy(); setMenu(null); }}>{t('terminal.copy')}</button>}
    </div>
  );
}
