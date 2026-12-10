import { useMemo, useState, type ReactNode } from 'react';
import { ApiError } from '../api';
import { iconImageId, importFavicon, uploadIcon } from '../iconImage';
import { ICON_TAGS, ICONS } from '../iconLibrary';
import { errorText, useT, type Messages } from '../i18n';
import { CloseIcon } from './Icons';
import { LIB_PREFIX, LibIcon, libIconName } from './LibIcon';

const NAMES = Object.keys(ICONS).sort();

/** Error text for a failed upload or favicon import. */
function iconError(err: unknown, t: Messages, favicon: boolean): string {
  const ti = t.admin.icons;
  if (err instanceof ApiError) {
    if (favicon && err.status === 404) return ti.faviconNotFound;
    if (favicon && err.status === 502) return ti.faviconUnreachable;
    if (err.status === 413) return ti.tooLarge;
    return errorText(err, t);
  }
  if (err instanceof Error && ['read', 'decode', 'canvas', 'encode'].includes(err.message)) return ti.unreadable;
  return errorText(err, t);
}

/**
 * Icon field for the admin: free text (emoji, or an image URL where allowed), the bundled library,
 * an own image (uploaded, pasted or dropped) and, for links, the target page's favicon.
 * Library icons are stored as "lib:<name>", own images as "img:<id>".
 */
export function IconPicker(props: {
  value: string;
  onChange: (value: string) => void;
  preview: ReactNode;
  placeholder: string;
  maxLength: number;
  label: string;
  /** Page whose favicon can be imported. Empty or invalid: button disabled. */
  faviconUrl?: string;
}) {
  const t = useT();
  const ti = t.admin.icons;
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<'upload' | 'favicon' | null>(null);
  const [err, setErr] = useState<((t: Messages) => string) | null>(null);
  const [dropping, setDropping] = useState(false);
  const lib = libIconName(props.value);
  const img = iconImageId(props.value);
  const faviconOk = !!props.faviconUrl && /^https?:\/\/[^/]+/i.test(props.faviconUrl.trim());

  const run = async (kind: 'upload' | 'favicon', fn: () => Promise<string>) => {
    setBusy(kind);
    setErr(null);
    try {
      props.onChange(await fn());
    } catch (e) {
      setErr(() => (tt: Messages) => iconError(e, tt, kind === 'favicon'));
    } finally {
      setBusy(null);
    }
  };

  const takeFile = (file: File | undefined | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErr(() => (tt: Messages) => tt.admin.icons.unreadable);
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setErr(() => (tt: Messages) => tt.admin.icons.tooLarge);
      return;
    }
    void run('upload', () => uploadIcon(file));
  };

  const names = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return NAMES;
    return NAMES.filter((n) => terms.every((term) => n.includes(term) || ICON_TAGS[n]?.includes(term)));
  }, [q]);

  return (
    <div
      className="icon-picker"
      data-dropping={dropping}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setDropping(false);
        takeFile(e.dataTransfer.files[0]);
      }}
    >
      <div className="icon-picker-row">
        {props.preview}
        <input
          className="input"
          value={lib || img ? '' : props.value}
          maxLength={props.maxLength}
          placeholder={lib ? ti.fromLibrary(lib) : img ? ti.ownImage : props.placeholder}
          aria-label={props.label}
          onChange={(e) => props.onChange(e.target.value)}
          onPaste={(e) => {
            const file = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
            if (file) {
              e.preventDefault();
              takeFile(file);
            }
          }}
        />
        <button type="button" className="btn btn-sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {ti.library}
        </button>
        {props.value && (
          <button type="button" className="icon-btn" aria-label={ti.clear} onClick={() => props.onChange('')}>
            <CloseIcon size={16} />
          </button>
        )}
      </div>
      <div className="icon-actions">
        <label className={`btn btn-sm${busy ? ' disabled' : ''}`}>
          {busy === 'upload' ? ti.working : ti.upload}
          <input
            type="file"
            accept="image/*,.ico"
            hidden
            disabled={!!busy}
            onChange={(e) => {
              takeFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
        {props.faviconUrl !== undefined && (
          <button
            type="button"
            className="btn btn-sm"
            disabled={!!busy || !faviconOk}
            title={faviconOk ? ti.faviconHint : ti.faviconNeedsUrl}
            onClick={() => void run('favicon', () => importFavicon(props.faviconUrl!.trim()))}
          >
            {busy === 'favicon' ? ti.working : ti.favicon}
          </button>
        )}
        <small className="faint">{ti.dropHint}</small>
      </div>
      {err && <div className="error-box">{err(t)}</div>}
      {open && (
        <div className="icon-panel">
          <input
            className="input"
            value={q}
            placeholder={ti.search}
            aria-label={ti.search}
            autoFocus
            onChange={(e) => setQ(e.target.value)}
            // Enter would submit the surrounding form.
            onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
          />
          {names.length === 0 ? (
            <small className="muted">{ti.none}</small>
          ) : (
            <div className="icon-grid" role="listbox" aria-label={ti.library}>
              {names.map((n) => (
                <button
                  type="button"
                  key={n}
                  role="option"
                  title={n}
                  aria-label={n}
                  aria-selected={lib === n}
                  onClick={() => {
                    props.onChange(LIB_PREFIX + n);
                    setOpen(false);
                  }}
                >
                  <LibIcon name={n} size={20} />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
