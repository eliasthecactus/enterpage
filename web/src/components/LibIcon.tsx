import { createElement } from 'react';
import { IMG_PREFIX, iconImageId, iconImageUrl } from '../iconImage';
import { ICONS } from '../iconLibrary';

/** Stored icon values that point into the bundled library look like "lib:truck". */
export const LIB_PREFIX = 'lib:';

/** Name of the library icon, or null when the value is an emoji, a URL or unknown. */
export function libIconName(icon: string | undefined): string | null {
  if (!icon?.startsWith(LIB_PREFIX)) return null;
  const name = icon.slice(LIB_PREFIX.length);
  return Object.hasOwn(ICONS, name) ? name : null;
}

const camel = (attr: string) => attr.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

/** Renders a bundled icon as inline SVG (no innerHTML, no request). */
export function LibIcon({ name, size = 18 }: { name: string; size?: number }) {
  const nodes = ICONS[name];
  if (!nodes) return null;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="lib-icon"
    >
      {nodes.map(([tag, attrs], i) =>
        createElement(tag, { key: i, ...Object.fromEntries(Object.entries(attrs).map(([k, v]) => [camel(k), v])) }),
      )}
    </svg>
  );
}

/** Category icon: own image, library icon or emoji. */
export function CategoryIcon({ icon, size = 16 }: { icon: string; size?: number }) {
  if (!icon) return null;
  const img = iconImageId(icon);
  if (img) return <img className="cat-img" src={iconImageUrl(img)} alt="" width={size} height={size} loading="lazy" />;
  const name = libIconName(icon);
  if (name) return <LibIcon name={name} size={size} />;
  if (icon.startsWith(LIB_PREFIX) || icon.startsWith(IMG_PREFIX)) return null;
  return <span aria-hidden>{icon}</span>;
}
