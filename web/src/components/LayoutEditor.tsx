import type { Category, SectionId, UserLayout } from '../../../shared/schema';
import { orderedCategories } from '../util';
import { OrderList } from './OrderList';
import { Segmented } from './Segmented';

export const SECTION_LABELS: Record<SectionId, string> = {
  status: 'Statusmeldungen',
  search: 'Suche',
  favorites: 'Favoriten',
  links: 'Links',
  personal: 'Eigene Links',
};

interface Props {
  layout: UserLayout;
  categories: Category[];
  onChange: (layout: UserLayout) => void;
  /** While an outage is active the status section can't be hidden. */
  lockStatus?: boolean;
  hidePersonal?: boolean;
}

export function LayoutEditor({ layout, categories, onChange, lockStatus, hidePersonal }: Props) {
  const set = <K extends keyof UserLayout>(key: K, value: UserLayout[K]) => onChange({ ...layout, [key]: value });
  const toggleIn = (key: 'hiddenCategories' | 'collapsedCategories', id: string, on: boolean) =>
    set(key, on ? [...new Set([...layout[key], id])] : layout[key].filter((x) => x !== id));
  const cats = orderedCategories(categories, layout);
  const sections = hidePersonal ? layout.sections.filter((s) => s.id !== 'personal') : layout.sections;

  return (
    <>
      <div className="group">
        <h3>Darstellung</h3>
        <Segmented
          label="Farbschema"
          value={layout.theme}
          onChange={(v) => set('theme', v)}
          options={[
            { value: 'system', label: 'System' },
            { value: 'light', label: 'Hell' },
            { value: 'dark', label: 'Dunkel' },
          ]}
        />
        <Segmented
          label="Dichte"
          value={layout.density}
          onChange={(v) => set('density', v)}
          options={[
            { value: 'comfortable', label: 'Komfortabel' },
            { value: 'compact', label: 'Kompakt' },
          ]}
        />
      </div>

      <div className="group">
        <h3>Links</h3>
        <Segmented
          label="Linkdarstellung"
          value={layout.linkStyle}
          onChange={(v) => set('linkStyle', v)}
          options={[
            { value: 'list', label: 'Liste' },
            { value: 'cards', label: 'Kacheln' },
          ]}
        />
        <Segmented<string>
          label="Spalten"
          value={String(layout.columns)}
          onChange={(v) => set('columns', v === 'auto' ? 'auto' : (Number(v) as 2 | 3 | 4))}
          options={[
            { value: 'auto', label: 'Auto' },
            { value: '2', label: '2 Spalten' },
            { value: '3', label: '3' },
            { value: '4', label: '4' },
          ]}
        />
      </div>

      <div className="group">
        <h3>Kopfbereich</h3>
        <label className="check">
          <input type="checkbox" checked={layout.showGreeting} onChange={(e) => set('showGreeting', e.target.checked)} />
          Begrüssung anzeigen
        </label>
        <label className="check">
          <input type="checkbox" checked={layout.showClock} onChange={(e) => set('showClock', e.target.checked)} />
          Datum und Uhrzeit anzeigen
        </label>
      </div>

      <div className="group">
        <h3>Sektionen</h3>
        <OrderList
          label="Reihenfolge der Sektionen"
          items={sections}
          getKey={(s) => s.id}
          onChange={(items) => {
            const rest = layout.sections.filter((s) => !items.some((i) => i.id === s.id));
            set('sections', [...items, ...rest]);
          }}
          render={(s) => {
            const locked = s.id === 'status' && lockStatus;
            return (
              <label className="check" title={locked ? 'Während einer Störung immer sichtbar' : undefined}>
                <input
                  type="checkbox"
                  checked={s.visible || !!locked}
                  disabled={!!locked}
                  onChange={(e) =>
                    set(
                      'sections',
                      layout.sections.map((x) => (x.id === s.id ? { ...x, visible: e.target.checked } : x)),
                    )
                  }
                />
                {SECTION_LABELS[s.id]}
              </label>
            );
          }}
        />
      </div>

      {cats.length > 0 && (
        <div className="group">
          <h3>Kategorien</h3>
          <OrderList
            label="Reihenfolge der Kategorien"
            items={cats}
            getKey={(c) => c.id}
            onChange={(items) => set('categoryOrder', items.map((c) => c.id))}
            render={(c) => (
              <label className="check">
                <input
                  type="checkbox"
                  checked={!layout.hiddenCategories.includes(c.id)}
                  onChange={(e) => toggleIn('hiddenCategories', c.id, !e.target.checked)}
                />
                {c.icon ? `${c.icon} ` : ''}
                {c.title}
              </label>
            )}
          />
        </div>
      )}
    </>
  );
}
