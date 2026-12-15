import {createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import {createPortal} from 'react-dom';

const Docked = createContext(false);
export const useIsModal = () => !useContext(Docked);

/** Keep dialogs on the web. The same panel can also be the content of a split view. */
export function usePanelHost() {
  const docked = useContext(Docked);
  return (children: ReactNode) => (docked ? children : createPortal(children, document.body));
}

export function Inspector({children, close, title}: {children: ReactNode; close: () => void; title: string}) {
  const pane = useRef<HTMLElement>(null);
  const [preferred, setPreferred] = useState(() => Number(localStorage.getItem('muster.inspectorWidth')) || 460);
  const [expanded, setExpanded] = useState(false);
  const [available, setAvailable] = useState(innerWidth);
  const overlay = available < 910 || expanded;
  const max = Math.max(360, available - (overlay ? 24 : 525));
  const width = expanded ? max : Math.min(Math.max(360, preferred), max);
  function resize(value: number) {
    const size = Math.round(Math.max(360, Math.min(value, max)));
    setExpanded(false);
    setPreferred(size);
    localStorage.setItem('muster.inspectorWidth', String(size));
  }
  const onClose = useRef(close);
  onClose.current = close;
  useLayoutEffect(() => {
    const element = pane.current!;
    const previous = document.activeElement as HTMLElement | null;
    const observe = new ResizeObserver(([entry]) => setAvailable(entry.contentRect.width));
    observe.observe(element.parentElement!);
    const key = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.key !== 'Escape' ||
        document.querySelector('body > .snippet-backdrop, .lightbox, .menu-backdrop') ||
        (event.target as HTMLElement)?.closest('.xterm')
      )
        return;
      event.preventDefault();
      onClose.current();
    };
    window.addEventListener('keydown', key);
    element.focus({preventScroll: true});
    return () => {
      observe.disconnect();
      window.removeEventListener('keydown', key);
      if (previous?.isConnected && previous !== document.body) previous.focus({preventScroll: true});
      else document.querySelector<HTMLElement>('[title="Changes and activity"]')?.focus();
    };
  }, []);
  return (
    <aside className={'mac-inspector' + (overlay ? ' over' : '')} ref={pane} tabIndex={-1} aria-label={title} style={{width}}>
      <div
        role="separator"
        className="inspector-resize"
        tabIndex={0}
        aria-label="Resize inspector"
        aria-orientation="vertical"
        aria-valuemin={360}
        aria-valuemax={max}
        aria-valuenow={width}
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) resize(pane.current!.getBoundingClientRect().right - event.clientX);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') resize(width + 24);
          else if (event.key === 'ArrowRight') resize(width - 24);
          else if (event.key === 'Home') resize(360);
          else if (event.key === 'End') resize(max);
          else return;
          event.preventDefault();
        }}
      />
      <header className="inspector-title">
        <strong>{title}</strong>
        <button aria-label={expanded ? 'Restore inspector' : 'Expand inspector'} onClick={() => setExpanded(!expanded)}>
          {expanded ? '↙' : '↗'}
        </button>
        <button aria-label="Close inspector" onClick={close}>
          ×
        </button>
      </header>
      <Docked.Provider value={true}>{children}</Docked.Provider>
    </aside>
  );
}
