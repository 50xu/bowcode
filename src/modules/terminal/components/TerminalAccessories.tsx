import { Keyboard, ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import type { Modifiers } from '@/modules/terminal/utils/terminalInput';

type Props = {
  modifiers: Modifiers;
  onModifier: (key: 'ctrl' | 'alt') => void;
  onKey: (key: string) => void;
  onCopy: () => void;
  onPaste: () => void;
  onHide: () => void;
  onFontSize: (delta: number) => void;
};

const keys = ['Esc', 'Tab', 'Ctrl', 'Alt', '←', '↑', '↓', '→', 'Home', 'End', 'PgUp', 'PgDn', '|', '/', '-', '~', '`', '$', '*'];

/** Rendered by TerminalSession on touch and narrow screens to preserve terminal keyboard focus. */
export function TerminalAccessories({ modifiers, onModifier, onKey, onCopy, onPaste, onHide, onFontSize }: Props) {
  const { t } = useTranslation('common');
  const chipBase = 'h-9 shrink-0 rounded-md border bg-[#1C2033] px-2.5 text-xs active:bg-[#262B40]';
  const chip = `${chipBase} border-[#262B40] text-[#E6E9F0]`;
  return (
    <div className="terminal-accessories -mx-3 -mb-3 shrink-0 border-t border-[#262B40] bg-[#0F1222] pb-[env(safe-area-inset-bottom)] [@media(min-width:768px)_and_(hover:hover)_and_(pointer:fine)]:hidden">
      <div className="flex gap-1.5 overflow-x-auto px-3 py-2 [scrollbar-width:none]" aria-label={t('terminal.keys')}>
        {typeof navigator.clipboard?.readText === 'function' && <button type="button" className={`${chipBase} border-[#4FD1C5] text-[#4FD1C5]`} onPointerDown={(event) => event.preventDefault()} onClick={onPaste}>{t('terminal.paste')}</button>}
        <button type="button" className={chip} onPointerDown={(event) => event.preventDefault()} onClick={onCopy}>{t('terminal.copy')}</button>
        {keys.map((key) => (
          <button key={key} type="button" aria-label={key} aria-pressed={key === 'Ctrl' ? modifiers.ctrl !== 'off' : key === 'Alt' ? modifiers.alt !== 'off' : undefined}
            title={key === 'Ctrl' ? t('terminal.modifierState', { key: 'Ctrl', state: t(`terminal.modifier.${modifiers.ctrl}`) }) : key === 'Alt' ? t('terminal.modifierState', { key: 'Alt', state: t(`terminal.modifier.${modifiers.alt}`) }) : undefined}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => key === 'Ctrl' || key === 'Alt' ? onModifier(key.toLowerCase() as 'ctrl' | 'alt') : onKey(key)}
            className={`${chip} ${(key === 'Ctrl' && modifiers.ctrl !== 'off') || (key === 'Alt' && modifiers.alt !== 'off') ? 'border-[#4FD1C5] text-[#4FD1C5]' : ''}`}>{key}</button>
        ))}
        <button type="button" className={chip} onPointerDown={(event) => event.preventDefault()} onClick={() => onFontSize(-1)}>A-</button>
        <button type="button" className={chip} onPointerDown={(event) => event.preventDefault()} onClick={() => onFontSize(1)}>A+</button>
        <button type="button" aria-label={t('terminal.hideKeyboard')} className={chip} onPointerDown={(event) => event.preventDefault()} onClick={onHide}><span className="flex items-center"><Keyboard size={16} /><ChevronDown size={12} /></span></button>
      </div>
    </div>
  );
}
