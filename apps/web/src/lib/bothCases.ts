// The Projects, Service and Payroll APIs answer in camelCase in some places and snake_case in others, while their screens
// were written against one spelling. This gives every object both spellings, so a column is never blank for that reason.
const snake = (key: string): string => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const camel = (key: string): string => key.replace(/_([a-z0-9])/g, (_m, c: string) => c.toUpperCase());

export function bothCases<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => bothCases(v)) as T;
  if (value === null || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return value;
  const out: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const v = bothCases(raw);
    out[key] = v;
    for (const other of [snake(key), camel(key)]) {
      if (!(other in (value as Record<string, unknown>))) out[other] = v;
    }
  }
  return out as T;
}
