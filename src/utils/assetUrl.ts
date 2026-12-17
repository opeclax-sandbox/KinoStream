export function resolveAppUrl(path: string, baseOverride?: string): string {
  if (!path.startsWith('/')) {
    return path;
  }
  const envBase =
    typeof import.meta !== 'undefined'
      ? (import.meta as {env?: {BASE_URL?: string}}).env?.BASE_URL
      : undefined;
  const rawBase = baseOverride ?? envBase ?? '/';
  const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  return `${normalizedBase}${path.slice(1)}`;
}
