import { useState, type ReactNode } from 'react';
import { useT } from '../i18n';
import { moveItem } from '../util';
import { DownIcon, GripIcon, UpIcon } from './Icons';

/** Reorderable list: drag and drop with the mouse, arrow buttons for keyboard users. */
export function OrderList<T>(props: {
  items: T[];
  getKey: (item: T) => string;
  render: (item: T) => ReactNode;
  onChange: (items: T[]) => void;
  label: string;
}) {
  const t = useT();
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const { items } = props;

  return (
    <ul className="order-list" aria-label={props.label}>
      {items.map((item, i) => (
        <li
          key={props.getKey(item)}
          draggable
          data-dragging={drag === i}
          data-over={over === i && drag !== null && drag !== i}
          onDragStart={(e) => {
            setDrag(i);
            e.dataTransfer.effectAllowed = 'move';
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(i);
          }}
          onDragLeave={() => setOver((o) => (o === i ? null : o))}
          onDrop={(e) => {
            e.preventDefault();
            if (drag !== null && drag !== i) props.onChange(moveItem(items, drag, i - drag));
            setDrag(null);
            setOver(null);
          }}
          onDragEnd={() => {
            setDrag(null);
            setOver(null);
          }}
        >
          <span className="drag-handle" aria-hidden>
            <GripIcon size={16} />
          </span>
          <div className="grow">{props.render(item)}</div>
          <button className="icon-btn" type="button" disabled={i === 0} onClick={() => props.onChange(moveItem(items, i, -1))} aria-label={t.common.moveUp}>
            <UpIcon size={16} />
          </button>
          <button className="icon-btn" type="button" disabled={i === items.length - 1} onClick={() => props.onChange(moveItem(items, i, 1))} aria-label={t.common.moveDown}>
            <DownIcon size={16} />
          </button>
        </li>
      ))}
    </ul>
  );
}
