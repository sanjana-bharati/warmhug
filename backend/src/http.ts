/** Errors and input validation shared by every route. */

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export const fail = (status: number, message: string): never => { throw new HttpError(status, message); };

export function text(v: unknown, name: string, max = 200, min = 1): string {
  if (typeof v !== 'string' || v.trim().length < min || v.length > max) throw new HttpError(400, `Please provide a valid ${name}`);
  return v.trim();
}
export function optionalText(v: unknown, name: string, max = 500): string | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  return text(v, name, max);
}
export function int(v: unknown, name: string, min = 1, max = 500): number {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (!Number.isInteger(n) || (n as number) < min || (n as number) > max) throw new HttpError(400, `Invalid ${name}`);
  return n as number;
}
export function oneOf<T extends string>(v: unknown, allowed: readonly T[], name: string): T {
  if (typeof v !== 'string' || !allowed.includes(v as T)) throw new HttpError(400, `Invalid ${name}`);
  return v as T;
}
export function phone(v: unknown): string | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const s = text(v, 'phone number', 20);
  if (!/^\+?[0-9 ()-]{7,20}$/.test(s)) throw new HttpError(400, 'Please provide a valid phone number');
  return s;
}

export const json = (statusCode: number, body: unknown) => ({
  statusCode,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
