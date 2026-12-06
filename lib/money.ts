/** Round half away from zero so worksheet figures and the gate use the same number. */
export function roundHalfUp(value: number, places: number): number {
  if (!Number.isFinite(value)) return value;
  const factor = 10 ** places;
  const sign = value < 0 ? -1 : 1;
  return (sign * Math.round(Math.abs(value) * factor + 1e-8)) / factor;
}

export function money(value: number, places = 2): number {
  return roundHalfUp(value, places);
}

export function parseMoney(raw: string): number {
  const cleaned = raw.replace(/[$,+\s]/g, "").replace(/^\((.*)\)$/, "-$1");
  const n = Number(cleaned);
  if (Number.isNaN(n)) {
    throw new Error(`Cannot read dollar amount "${raw}"`);
  }
  return n;
}

export function tokens(value: string): string[] {
  return value
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 4);
}

export function significantOverlap(a: string, b: string): boolean {
  const left = new Set(tokens(a));
  const right = tokens(b);
  return right.some((token) => left.has(token));
}

export function namesMatch(a: string, b: string): boolean {
  const norm = (s: string) =>
    s
      .toUpperCase()
      .replace(/[^A-Z\s]/g, " ")
      .split(/\s+/)
      .filter((part) => part && part.length > 1);
  const left = norm(a);
  const right = new Set(norm(b));
  if (left.length === 0 || right.size === 0) return false;
  const shared = left.filter((part) => right.has(part));
  const firstOk = left[0] === [...right][0] || shared.includes(left[0]);
  const lastOk = shared.includes(left[left.length - 1]);
  return firstOk && lastOk;
}
