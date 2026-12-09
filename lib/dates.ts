/** All dates are handled as ISO calendar strings 'YYYY-MM-DD' (no time zones). */

export type ISODate = string;

/** 'M/D/YYYY' or 'MM/DD/YYYY' (optionally followed by a time) → 'YYYY-MM-DD'. */
export function parseUSDate(raw: string | null | undefined): ISODate | null {
  if (!raw) return null;
  const m = String(raw).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})(?:\s.*)?$/);
  if (!m) return null;
  let y = Number(m[3]);
  if (m[3].length === 2) y += 2000;
  const mo = Number(m[1]);
  const d = Number(m[2]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function toUTC(d: ISODate): Date {
  const [y, m, dd] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, dd));
}
export function fromUTC(d: Date): ISODate {
  return d.toISOString().slice(0, 10);
}
export function addDays(d: ISODate, n: number): ISODate {
  const t = toUTC(d);
  t.setUTCDate(t.getUTCDate() + n);
  return fromUTC(t);
}
export function addYears(d: ISODate, n: number): ISODate {
  const [y, m, dd] = d.split("-").map(Number);
  // Feb 29 + 1y → Feb 28 (IRS: anniversary of acquisition)
  const last = new Date(Date.UTC(y + n, m, 0)).getUTCDate();
  return `${y + n}-${String(m).padStart(2, "0")}-${String(Math.min(dd, last)).padStart(2, "0")}`;
}
export function daysBetween(a: ISODate, b: ISODate): number {
  return Math.round((toUTC(b).getTime() - toUTC(a).getTime()) / 86_400_000);
}
export function todayISO(): ISODate {
  // Local calendar date of the machine running the app.
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
}
/** IRS: long-term if held MORE than one year (sold after the 1-year anniversary). */
export function isLongTerm(openDate: ISODate, closeDate: ISODate): boolean {
  return closeDate > addYears(openDate, 1);
}
/** Third Friday of a month (standard monthly option expiry). */
export function thirdFriday(year: number, month1: number): ISODate {
  const first = new Date(Date.UTC(year, month1 - 1, 1));
  const offset = (5 - first.getUTCDay() + 7) % 7; // 5 = Friday
  return fromUTC(new Date(Date.UTC(year, month1 - 1, 1 + offset + 14)));
}
