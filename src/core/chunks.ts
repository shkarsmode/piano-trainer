import type { Song } from './types';

export type ChunkSize = 0 | 2 | 3 | 4;

const userNotesPerMeasure = (song: Song) => {
  const counts = new Array(song.measures.length - 1).fill(0);
  for (const n of song.notes) if (n.part !== 'bg') counts[n.measure]++;
  return counts as number[];
};

export function pickSize(song: Song): 2 | 3 | 4 {
  const counts = userNotesPerMeasure(song);
  const full = song.pickup ? counts.slice(1) : counts;
  if (!full.length) return 4;
  const avgNotes = full.reduce((a, b) => a + b, 0) / full.length;
  const first = song.pickup ? 1 : 0;
  const avgDur = (song.measures[song.measures.length - 1] - song.measures[first]) / full.length;
  for (const s of [4, 3, 2] as const) {
    if (avgNotes * s <= 28 && avgDur * s <= 14) return s;
  }
  return 2;
}

export function autoChunks(song: Song, size: ChunkSize = 0): number[] {
  const total = song.measures.length - 1;
  if (total <= 1) return [0];
  const s = size || pickSize(song);
  const first = song.pickup ? 1 : 0;
  let b = [0];
  for (let m = first + s; m < total; m += s) b.push(m);
  const tail = total - b[b.length - 1];
  if (b.length > 1 && tail < Math.max(2, Math.ceil(s / 2))) b.pop();
  b = dropEmpty(song, b);
  return b;
}

export function dropEmpty(song: Song, boundaries: number[]): number[] {
  const counts = userNotesPerMeasure(song);
  const total = counts.length;
  const b = [...boundaries];
  for (let changed = true; changed && b.length > 1; ) {
    changed = false;
    const ranges = chunkRanges(b, total);
    for (let i = 0; i < ranges.length; i++) {
      let notes = 0;
      for (let m = ranges[i][0]; m < ranges[i][1]; m++) notes += counts[m];
      if (notes > 0) continue;
      b.splice(i === 0 ? 1 : i, 1);
      changed = true;
      break;
    }
  }
  return b;
}

export function chunkRanges(boundaries: number[], total: number): Array<[number, number]> {
  return boundaries.map((b, i) => [b, i + 1 < boundaries.length ? boundaries[i + 1] : total]);
}

export function chunkIndexAt(boundaries: number[], measure: number): number {
  let i = 0;
  while (i + 1 < boundaries.length && boundaries[i + 1] <= measure) i++;
  return i;
}

export function normalize(boundaries: number[], total: number): number[] {
  const set = [...new Set(boundaries.filter((m) => m > 0 && m < total))].sort((a, b) => a - b);
  return [0, ...set];
}

export function toggleBoundary(boundaries: number[], measure: number, total: number): number[] {
  if (measure <= 0 || measure >= total) return boundaries;
  return boundaries.includes(measure)
    ? normalize(boundaries.filter((m) => m !== measure), total)
    : normalize([...boundaries, measure], total);
}

export function moveBoundary(boundaries: number[], index: number, delta: number, total: number): number[] {
  if (index <= 0 || index >= boundaries.length) return boundaries;
  const lo = boundaries[index - 1] + 1;
  const hi = (index + 1 < boundaries.length ? boundaries[index + 1] : total) - 1;
  const next = Math.max(lo, Math.min(hi, boundaries[index] + delta));
  const res = [...boundaries];
  res[index] = next;
  return res;
}

export function mergeWithNext(boundaries: number[], index: number): number[] {
  if (index < 0 || index + 1 >= boundaries.length) return boundaries;
  return boundaries.filter((_, i) => i !== index + 1);
}

export function splitChunk(boundaries: number[], index: number, total: number, at?: number): number[] {
  const [a, b] = chunkRanges(boundaries, total)[index] ?? [0, 0];
  if (b - a < 2) return boundaries;
  const m = at !== undefined && at > a && at < b ? at : a + Math.ceil((b - a) / 2);
  return normalize([...boundaries, m], total);
}

export const rangeKey = (a: number, b: number) => `${a}-${b}`;
