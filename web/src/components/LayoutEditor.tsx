import type { Category, UserLayout } from '../../../shared/schema';
import { useT } from '../i18n';
import { orderedCategories } from '../util';
import { CategoryIcon } from './LibIcon';
import { OrderList } from './OrderList';
import { Segmented } from './Segmented';

interface Props {
  layout: UserLayout;
  categories: Category[];
  onChange: (layout: UserLayout) => void;
  /** While an outage is active the status section can't be hidden. */
  lockStatus?: boolean;
  hidePersonal?: boolean;
}

export function LayoutEditor({ layout, categories, onChange, lockStatus, hidePersonal }: Props) {
  const t = useT();
  const l = t.layout;
  const set = <K extends keyof UserLayout>(key: K, value: UserLayout[K]) => onChange({ ...layout, [key]: value });
  const toggleIn = (key: 'hiddenCategories' | 'collapsedCategories', id: string, on: boolean) =>
    set(key, on ? [...new Set([...layout[key], id])] : layout[key].filter((x) => x !== id));
  const cats = orderedCategories(categories, layout);
  const sections = hidePersonal ? layout.sections.filter((s) => s.id !== 'personal') : layout.sections;

  return (
    <>
      <div className="group">
        <h3>{l.appearance}</h3>
        <Segmented
          label={l.colorScheme}
          value={layout.theme}
          onChange={(v) => set('theme', v)}
          options={[
            { value: 'system', label: l.system },
            { value: 'light', label: l.light },
            { value: 'dark', label: l.dark },
          ]}
        />
        <Segmented
          label={l.density}
          value={layout.density}
          onChange={(v) => set('density', v)}
          options={[
            { value: 'comfortable', label: l.comfortable },
            { value: 'compact', label: l.compact },
          ]}
        />
      </div>

      <div className="group">
        <h3>{l.links}</h3>
        <Segmented
          label={l.linkStyle}
          value={layout.linkStyle}
          onChange={(v) => set('linkStyle', v)}
          options={[
            { value: 'list', label: l.list },
            { value: 'cards', label: l.cards },
          ]}
        />
        <Segmented<string>
          label={l.columns}
          value={String(layout.columns)}
          onChange={(v) => set('columns', v === 'auto' ? 'auto' : (Number(v) as 2 | 3 | 4))}
          options={[
            { value: 'auto', label: l.auto },
            { value: '2', label: l.twoColumns },
            { value: '3', label: '3' },
            { value: '4', label: '4' },
          ]}
        />
      </div>

      <div className="group">
        <h3>{l.header}</h3>
        <label className="check">
          <input type="checkbox" checked={layout.showGreeting} onChange={(e) => set('showGreeting', e.target.checked)} />
          {l.showGreeting}
        </label>
        <label className="check">
          <input type="checkbox" checked={layout.showClock} onChange={(e) => set('showClock', e.target.checked)} />
          {l.showClock}
        </label>
      </div>

      <div className="group">
        <h3>{l.sections}</h3>
        <OrderList
          label={l.sectionOrder}
          items={sections}
          getKey={(s) => s.id}
          onChange={(items) => {
            const rest = layout.sections.filter((s) => !items.some((i) => i.id === s.id));
            set('sections', [...items, ...rest]);
          }}
          render={(s) => {
            const locked = s.id === 'status' && lockStatus;
            return (
              <label className="check" title={locked ? l.lockedDuringOutage : undefined}>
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
                {l.sectionLabels[s.id]}
              </label>
            );
          }}
        />
      </div>

      {cats.length > 0 && (
        <div className="group">
          <h3>{l.categories}</h3>
          <OrderList
            label={l.categoryOrder}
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
                <CategoryIcon icon={c.icon} size={15} />
                {c.title}
              </label>
            )}
          />
        </div>
      )}
    </>
  );
}
