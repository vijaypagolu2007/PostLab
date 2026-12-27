import { useLayoutEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Grid3X3, LayoutTemplate, Minus, Plus, X } from 'lucide-react';
import { PRESET_LIST } from '../lib/defaults';
import type { PresetId } from '../lib/types';

export function Modal({ title, children, close }: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} className="studio-modal" aria-labelledby={id}
      onCancel={close} onClick={e => { if (e.target === ref.current) close(); }}>
      <div className="modal-inner">
        <div className="modal-title">
          <h2 id={id}>{title}</h2>
          <button aria-label="Close" onClick={close}><X size={19} /></button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function Presets({ active, select, dirty, reset }: {
  active: PresetId; select: (preset: PresetId) => void; dirty: boolean; reset: () => void;
}) {
  const [view, setView] = useState<'list' | 'reset' | null>(null);
  const label = PRESET_LIST.find(p => p.id === active)?.label;
  const close = () => setView(null);
  return (
    <>
      <button aria-label={'Presets, current preset ' + label} aria-haspopup="dialog"
        className="preset-picker" onClick={() => setView('list')}>
        <LayoutTemplate size={17} /><span>{label}</span><strong>Presets</strong><ChevronDown size={15} />
      </button>
      {view === 'list' && (
        <Modal title="Presets" close={close}>
          <p>Each preset keeps its own draft on this device.</p>
          <div className="choice-grid">
            {PRESET_LIST.map(p => (
              <button key={p.id} aria-pressed={active === p.id}
                onClick={() => { select(p.id); close(); }}>
                <strong>{p.label}</strong><small>{p.description}</small>
              </button>
            ))}
          </div>
          <button className="text-danger px-2" disabled={!dirty} onClick={() => setView('reset')}>Reset preset</button>
        </Modal>
      )}
      {view === 'reset' && (
        <Modal key="reset" title="Reset preset?" close={close}>
          <p>This replaces your edits to {label} with the original preset.</p>
          <div className="flex flex-wrap justify-end gap-3">
            <button onClick={close}>Cancel</button>
            <button className="rounded-xl px-4 bg-[#B42318] text-white" onClick={() => { reset(); close(); }}>Confirm reset</button>
          </div>
        </Modal>
      )}
    </>
  );
}

export function Canvas({ grid, toggle, children }: {
  grid: boolean; toggle: () => void; children: ReactNode;
}) {
  const [zoom, setZoom] = useState(1);
  const viewport = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = viewport.current!;
    const paper = el.firstElementChild!;
    // Keep the same focal point as the inspector opens, closes or resizes.
    let center = 0.5;
    let width = 0;
    const align = () => {
      width = el.scrollWidth;
      el.scrollLeft = center * width - el.clientWidth / 2;
    };
    const remember = () => {
      if (width === el.scrollWidth && width > el.clientWidth) {
        center = (el.scrollLeft + el.clientWidth / 2) / width;
      }
    };
    align();
    el.scrollTop = 0;
    const observer = new ResizeObserver(align);
    observer.observe(el);
    observer.observe(paper);
    el.addEventListener('scroll', remember);
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', remember);
    };
  }, [zoom]);
  return (
    <section aria-label="Post canvas" className="studio-canvas">
      <div className="canvas-space">
        <div className="canvas-view" ref={viewport} aria-label="Artboard preview" role="region" tabIndex={zoom > 1 ? 0 : undefined}>
          <div className="paper" style={{ width: 'calc(min(100cqw, 80cqh) * ' + zoom + ')' }}>
            {children}
          </div>
        </div>
      </div>
      <div role="group" aria-label="Canvas controls" className="canvas-tools">
        <button aria-label="Zoom out" disabled={zoom === 1} onClick={() => setZoom(zoom - 0.5)}><Minus /></button>
        <button aria-label="Fit canvas" onClick={() => setZoom(1)}>{zoom === 1 ? 'Fit' : zoom * 100 + '%'}</button>
        <button aria-label="Zoom in" disabled={zoom === 4} onClick={() => setZoom(zoom + 0.5)}><Plus /></button>
        <i />
        <button aria-label="Toggle post grid" data-tip="Post grid" aria-pressed={grid} onClick={toggle}><Grid3X3 /></button>
      </div>
    </section>
  );
}
