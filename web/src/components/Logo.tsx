interface Props {
  hasLight: boolean;
  hasDark: boolean;
  dark: boolean;
  version?: number | string;
  alt: string;
}

/** Picks the logo matching the theme, falls back to the other variant. */
export function Logo({ hasLight, hasDark, dark, version = 0, alt }: Props) {
  const variant = dark ? (hasDark ? 'dark' : hasLight ? 'light' : null) : hasLight ? 'light' : hasDark ? 'dark' : null;
  if (!variant) return null;
  return <img src={`/api/public/assets/logo-${variant}?v=${version}`} alt={alt} />;
}
