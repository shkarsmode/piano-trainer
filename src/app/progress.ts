import { dbAll, dbGet, dbPut } from '../data/db';
import type { MeasureStats, UnitProgress } from './learnPlan';

export interface SongProgress {
  songId: string;
  boundaries: number[] | null;
  units: Record<string, UnitProgress>;
  current: string | null;
  measureStats: MeasureStats;
  bestTempo: number;
  bestAccuracy: number;
  totalMs: number;
  lastPlayed: number;
}

export const emptyProgress = (songId: string): SongProgress => ({
  songId,
  boundaries: null,
  units: {},
  current: null,
  measureStats: {},
  bestTempo: 0,
  bestAccuracy: 0,
  totalMs: 0,
  lastPlayed: 0,
});

export async function loadProgress(songId: string): Promise<SongProgress> {
  const p = await dbGet<SongProgress>('progress', songId);
  return p ? { ...emptyProgress(songId), ...p } : emptyProgress(songId);
}

export async function loadAllProgress(): Promise<Record<string, SongProgress>> {
  const list = await dbAll<SongProgress>('progress');
  return Object.fromEntries(list.filter((p) => p?.songId).map((p) => [p.songId, { ...emptyProgress(p.songId), ...p }]));
}

export const saveProgress = (p: SongProgress) => dbPut('progress', p.songId, p);

export function dayKey(d = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export interface DayRecord {
  day: string;
  ms: number;
}

export async function loadDays(): Promise<Record<string, number>> {
  const list = await dbAll<DayRecord>('days');
  return Object.fromEntries(list.filter((d) => d?.day).map((d) => [d.day, d.ms]));
}

export const saveDay = (day: string, ms: number) => dbPut<DayRecord>('days', day, { day, ms });

const MIN_DAY_MS = 60_000;

export function dayStreak(days: Record<string, number>, today = new Date()): number {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if ((days[dayKey(d)] ?? 0) < MIN_DAY_MS) d.setDate(d.getDate() - 1);
  let n = 0;
  while ((days[dayKey(d)] ?? 0) >= MIN_DAY_MS) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}
