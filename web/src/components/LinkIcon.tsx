import { useState } from 'react';

interface Props {
  icon?: string;
  url: string;
  title: string;
  big?: boolean;
}

/** Emoji, image URL, the target's favicon, or initials as last fallback. */
export function LinkIcon({ icon, url, title, big }: Props) {
  const [failed, setFailed] = useState(false);
  const cls = `link-icon${big ? ' big' : ''}`;
  const initials = title
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  if (icon && /^https:\/\//.test(icon) && !failed) {
    return (
      <span className={cls}>
        <img src={icon} alt="" loading="lazy" onError={() => setFailed(true)} />
      </span>
    );
  }
  if (icon && !/^https?:\/\//.test(icon)) {
    return (
      <span className={cls} aria-hidden>
        {icon}
      </span>
    );
  }
  let favicon = '';
  try {
    const u = new URL(url);
    if (u.protocol === 'https:') favicon = `${u.origin}/favicon.ico`;
  } catch {
    /* invalid url: initials */
  }
  if (favicon && !failed) {
    return (
      <span className={cls}>
        <img src={favicon} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      </span>
    );
  }
  return (
    <span className={cls} aria-hidden>
      <span className="initials">{initials}</span>
    </span>
  );
}
