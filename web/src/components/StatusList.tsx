import type { ReactNode } from 'react';
import type { Severity, StatusMessage } from '../../../shared/schema';
import { relativeDay } from '../util';
import { AlertIcon, CheckCircleIcon, CloseIcon, InfoIcon, WrenchIcon, XCircleIcon } from './Icons';

export const SEVERITY_LABELS: Record<Severity, string> = {
  outage: 'Störung',
  warning: 'Warnung',
  maintenance: 'Wartung',
  info: 'Info',
  resolved: 'Behoben',
};

export const SeverityIcon = ({ severity }: { severity: Severity }) => {
  switch (severity) {
    case 'outage':
      return <XCircleIcon size={20} />;
    case 'warning':
      return <AlertIcon size={20} />;
    case 'maintenance':
      return <WrenchIcon size={20} />;
    case 'resolved':
      return <CheckCircleIcon size={20} />;
    default:
      return <InfoIcon size={20} />;
  }
};

/** Plain text with line breaks; http(s) URLs become links. No HTML is ever interpreted. */
export function Linkify({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  const re = /https?:\/\/[^\s<>"')]+/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    parts.push(text.slice(last, m.index));
    parts.push(
      <a key={m.index} href={m[0]} target="_blank" rel="noopener noreferrer">
        {m[0]}
      </a>,
    );
    last = (m.index ?? 0) + m[0].length;
  }
  parts.push(text.slice(last));
  return <>{parts}</>;
}

function timeText(m: StatusMessage) {
  const now = new Date();
  const bits: string[] = [];
  if (m.startsAt) {
    const s = new Date(m.startsAt);
    bits.push(s > now ? `ab ${relativeDay(s)}` : `seit ${relativeDay(s)}`);
  } else {
    bits.push(`gemeldet ${relativeDay(new Date(m.createdAt))}`);
  }
  if (m.endsAt) bits.push(`bis ${relativeDay(new Date(m.endsAt))}`);
  return bits.join(' · ');
}

export function StatusCard({ m, onDismiss }: { m: StatusMessage; onDismiss?: () => void }) {
  return (
    <article className={`status status-${m.severity}`} role={m.severity === 'outage' ? 'alert' : undefined}>
      <span className="status-icon">
        <SeverityIcon severity={m.severity} />
      </span>
      <div>
        <div className="status-head">
          <strong>{m.title}</strong>
          <span className="badge">{SEVERITY_LABELS[m.severity]}</span>
          {m.service && <span className="badge" style={{ ['--c' as string]: 'var(--text-muted)' }}>{m.service}</span>}
        </div>
        {m.body && (
          <p className="status-body">
            <Linkify text={m.body} />
          </p>
        )}
        <div className="status-time">{timeText(m)}</div>
      </div>
      {onDismiss ? (
        <button className="icon-btn" onClick={onDismiss} aria-label={`Meldung "${m.title}" ausblenden`}>
          <CloseIcon size={16} />
        </button>
      ) : (
        <span />
      )}
    </article>
  );
}
