import { Monitor, Moon, Sun } from 'lucide-react';
import { useEffect, useLayoutEffect, useState } from 'react';

const preferenceKey = 'bobbys-post-lab:appearance';
const icons = { light: Sun, dark: Moon, system: Monitor };
type Appearance = keyof typeof icons;

function readPreference(): Appearance {
  try {
    const mode = localStorage.getItem(preferenceKey);
    if (mode === 'light' || mode === 'dark') return mode;
  } catch {
    // Browsers can deny storage even for reads.
  }
  return 'system';
}

export function EditorAppearance() {
  const [mode, setMode] = useState(readPreference);
  const [temporary, setTemporary] = useState(false);
  const Icon = icons[mode];

  useLayoutEffect(() => {
    document.documentElement.dataset.appearance = mode;
  }, [mode]);

  function choose(next: Appearance) {
    setMode(next);
    try {
      localStorage.setItem(preferenceKey, next);
      setTemporary(false);
    } catch {
      setTemporary(true);
    }
  }

  return (
    <div className="relative">
      <Icon aria-hidden="true" size={16} className="pointer-events-none absolute top-2 left-2 text-secondary" />
      <select
        aria-label="Editor appearance"
        data-tip="Editor appearance"
        value={mode}
        onChange={(e) => choose(e.currentTarget.value as Appearance)}
        className="block h-8 w-8 sm:w-auto appearance-none sm:appearance-auto rounded-md border border-line bg-panel pl-8 sm:pr-1 text-xs font-semibold text-ink cursor-pointer focus-visible:outline-2 focus-visible:outline-focus"
      >
        <option value="light">Light</option>
        <option value="dark">Dark</option>
        <option value="system">System</option>
      </select>
      {temporary && (
        <span role="status" className="absolute top-full right-0 z-30 w-32 rounded bg-warning text-danger p-1 text-xs">
          Appearance applies to this tab only.
        </span>
      )}
    </div>
  );
}

// Render outside scrollable panels so their overflow cannot cut off the hint.
export function EditorTooltip() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number; above: boolean }>();
  useEffect(() => {
    let timer: number;
    const hide = () => {
      window.clearTimeout(timer);
      setTip(undefined);
    };
    function show(event: PointerEvent | FocusEvent) {
      if ('pointerType' in event && event.pointerType === 'touch') return;
      const target = event.target instanceof Element && event.target.closest<HTMLElement>('[data-tip]');
      if (!target || !target.dataset.tip) return;
      if (event.type === 'focusin' && !target.matches(':focus-visible')) return;
      hide();
      timer = window.setTimeout(() => {
        if (!target.isConnected) return;
        const rect = target.getBoundingClientRect();
        const edge = Math.min(window.innerWidth / 2, parseFloat(getComputedStyle(document.documentElement).fontSize) * 7 + 8);
        const above = rect.top > window.innerHeight / 2;
        setTip({
          text: target.dataset.tip ?? '',
          x: Math.max(edge, Math.min(window.innerWidth - edge, rect.left + rect.width / 2)),
          y: above ? rect.top - 6 : rect.bottom + 6,
          above,
        });
      }, 400);
    }
    document.addEventListener('pointerover', show);
    document.addEventListener('focusin', show);
    const dismiss = ['pointerout', 'pointerdown', 'focusout', 'keydown', 'scroll', 'resize'];
    dismiss.forEach((name) => window.addEventListener(name, hide, true));
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointerover', show);
      document.removeEventListener('focusin', show);
      dismiss.forEach((name) => window.removeEventListener(name, hide, true));
    };
  }, []);

  if (!tip) return null;
  return (
    <div
      role="tooltip"
      style={{ left: tip.x, top: tip.y }}
      className={`fixed pointer-events-none z-50 w-max max-w-[min(14rem,calc(100vw-16px))] wrap-anywhere -translate-x-1/2 rounded border border-line bg-panel px-2 py-1 text-xs text-ink shadow-lg ${tip.above ? '-translate-y-full' : ''}`}
    >
      {tip.text}
    </div>
  );
}
