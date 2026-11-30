/**
 * Deep clone for plain JSON-like game data (objects, arrays, primitives).
 * Used instead of `structuredClone`, which is not available on every
 * React Native JS engine.
 */
export function deepClone<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => deepClone(v)) as T;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = deepClone(v);
  return out as T;
}
