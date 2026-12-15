export type Part = 'R' | 'L' | 'bg';
export type Hand = 'R' | 'L';
export type Level = 'easy' | 'medium' | 'hard';

export interface Note {
  id: number;
  midi: number;
  time: number;
  dur: number;
  vel: number;
  part: Part;
  measure: number;
  finger?: number;
  flat?: boolean;
}

export interface Beat {
  time: number;
  downbeat: boolean;
}

export interface PedalSpan {
  start: number;
  end: number;
}

export interface Song {
  id: string;
  title: string;
  composer: string;
  level: Level;
  builtin: boolean;
  bpm: number;
  meter: [number, number];
  notes: Note[];
  measures: number[];
  pickup: boolean;
  beats: Beat[];
  pedal: PedalSpan[];
  duration: number;
  hasFingers: boolean;
  source?: string;
  info?: string;
}

export const measureCount = (song: Song) => song.measures.length - 1;

export const measureLabel = (song: Song, index: number) => (song.pickup ? index : index + 1);

export function measureAt(song: Song, time: number): number {
  const m = song.measures;
  let lo = 0;
  let hi = m.length - 2;
  if (time <= m[0]) return 0;
  if (time >= m[hi + 1]) return hi;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (m[mid] <= time + 1e-6) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function partsIn(song: Song, from: number, to: number): Set<Part> {
  const res = new Set<Part>();
  for (const n of song.notes) {
    if (n.time >= from - 1e-6 && n.time < to - 1e-6) res.add(n.part);
  }
  return res;
}
