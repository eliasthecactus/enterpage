import { useEffect, type ReactNode } from 'react';
import { useT } from '../i18n';
import { CloseIcon } from './Icons';

function useEscape(onClose: () => void) {
  useEffect(() => {
    const fn = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, [onClose]);
}

export function Drawer(props: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const t = useT();
  useEscape(props.onClose);
  return (
    <>
      <div className="backdrop" onClick={props.onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={props.title}>
        <div className="drawer-head">
          <h2>{props.title}</h2>
          <button className="icon-btn" onClick={props.onClose} aria-label={t.common.close}>
            <CloseIcon />
          </button>
        </div>
        <div className="drawer-body">{props.children}</div>
        {props.footer && <div className="drawer-foot">{props.footer}</div>}
      </aside>
    </>
  );
}

export function Modal(props: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const t = useT();
  useEscape(props.onClose);
  return (
    <>
      <div className="backdrop modal-backdrop" onClick={props.onClose} />
      <div className="modal" role="dialog" aria-modal="true" aria-label={props.title}>
        <div className="modal-head">
          <h2>{props.title}</h2>
          <button className="icon-btn" onClick={props.onClose} aria-label={t.common.close}>
            <CloseIcon />
          </button>
        </div>
        <div className="modal-body">{props.children}</div>
        {props.footer && <div className="modal-foot">{props.footer}</div>}
      </div>
    </>
  );
}
