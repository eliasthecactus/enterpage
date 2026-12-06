import { useMemo, useState, type ReactNode } from 'react';
import { ICON_TAGS, ICONS } from '../iconLibrary';
import { useT } from '../i18n';
import { CloseIcon } from './Icons';
import { LIB_PREFIX, LibIcon, libIconName } from './LibIcon';

const NAMES = Object.keys(ICONS).sort();

/**
 * Icon field for the admin: free text (emoji, or an image URL where allowed) plus the bundled library.
 * Library icons are stored as "lib:<name>".
 */
export function IconPicker(props: {
  value: string;
  onChange: (value: string) => void;
  preview: ReactNode;
  placeholder: string;
  maxLength: number;
  label: string;
}) {
  const t = useT();
  const ti = t.admin.icons;
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const lib = libIconName(props.value);

  const names = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return NAMES;
    return NAMES.filter((n) => terms.every((term) => n.includes(term) || ICON_TAGS[n]?.includes(term)));
  }, [q]);

  return (
    <div className="icon-picker">
      <div className="icon-picker-row">
        {props.preview}
        <input
          className="input"
          value={lib ? '' : props.value}
          maxLength={props.maxLength}
          placeholder={lib ? ti.fromLibrary(lib) : props.placeholder}
          aria-label={props.label}
          onChange={(e) => props.onChange(e.target.value)}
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
