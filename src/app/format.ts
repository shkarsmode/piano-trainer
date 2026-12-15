import type { PassStats } from '../core/scoring';

export const formatPct = (v: number) => `${Math.round(v * 100)}%`;

export function passLine(s: PassStats): string {
  const parts = [`ошибок ${s.wrong}`, `пропущено ${s.missed}`];
  if (s.mode === 'tempo') parts.push(`рано ${s.early}`, `поздно ${s.late}`);
  return parts.join(' · ');
}

export function formatMinutes(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} мин`;
  return `${Math.floor(m / 60)} ч ${m % 60} мин`;
}

export function plural(n: number, one: string, few: string, many: string) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}
