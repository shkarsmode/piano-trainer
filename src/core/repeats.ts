import { chunkRanges } from './chunks';
import type { Hand, Song } from './types';

/**
 * Где ещё в песне звучит то же, что в куске: целиком и отдельно каждая рука.
 * Такты сравниваются по нотам: высота и место в такте в долях, поэтому повтор
 * находится и в другом темпе. Место может не совпадать с границами кусков.
 */

export interface RepeatPlace {
  /** Первый такт места. */
  from: number;
  /** Такт сразу после места. */
  to: number;
  /** Все ноты совпали. */
  exact: boolean;
  /** Такты куска (не места), где ноты отличаются, по рукам. */
  diff: Record<Hand, number[]>;
  /** Похожесть от 0 до 1. */
  score: number;
}

export interface Places {
  prev: RepeatPlace[];
  next: RepeatPlace[];
}

export interface ChunkRepeats {
  /** Руки, которые играют в куске. */
  hands: Hand[];
  /** Места, где совпадают обе руки. Рука, которая в куске молчит, должна молчать и там. */
  all: Places;
  R: Places | null;
  L: Places | null;
}

const HANDS: readonly Hand[] = ['R', 'L'];
/** Допуск по месту ноты в долях: живое исполнение не попадает в сетку точно. */
const TOLERANCE = 0.3;
/** Нота чуть раньше тактовой черты относится к следующему такту. */
const EARLY = 0.15;
/** Ниже этой похожести место не считается повтором. */
export const SIMILAR = 0.75;

interface BarNote {
  midi: number;
  pos: number;
}

type Bars = Record<Hand, BarNote[][]>;

/** Время в доли по сетке песни. Без сетки null. */
function beatClock(song: Song): ((t: number) => number) | null {
  const b = song.beats.map((x) => x.time);
  if (b.length < 2) return null;
  const last = b.length - 1;
  const step = (i: number) => Math.max(1e-6, b[i + 1] - b[i]);
  return (t) => {
    if (t <= b[0]) return (t - b[0]) / step(0);
    if (t >= b[last]) return last + (t - b[last]) / step(last - 1);
    let lo = 0;
    let hi = last;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (b[mid] <= t) lo = mid;
      else hi = mid;
    }
    return lo + (t - b[lo]) / step(lo);
  };
}

function barNotes(song: Song): Bars {
  const total = song.measures.length - 1;
  const bars: Bars = { R: [], L: [] };
  for (const h of HANDS) bars[h] = Array.from({ length: total }, () => []);
  if (total <= 0) return bars;
  const clock = beatClock(song);
  const meterBeats = Math.max(1, song.meter[0]);
  const at = clock
    ? (t: number) => clock(t)
    : (t: number) => {
        let m = 0;
        while (m + 1 < total && song.measures[m + 1] <= t) m++;
        const a = song.measures[m];
        const len = Math.max(1e-6, song.measures[m + 1] - a);
        return (m + (t - a) / len) * meterBeats;
      };
  const starts = song.measures.map((t, i) => (clock ? clock(t) : i * meterBeats));
  for (const n of song.notes) {
    if (n.part !== 'R' && n.part !== 'L') continue;
    const beat = at(n.time);
    let m = 0;
    while (m + 1 < total && starts[m + 1] - EARLY <= beat) m++;
    bars[n.part][m].push({ midi: n.midi, pos: beat - starts[m] });
  }
  for (const h of HANDS) for (const list of bars[h]) list.sort((x, y) => x.pos - y.pos || x.midi - y.midi);
  return bars;
}

/** Сколько нот двух тактов нашли пару: та же высота и место в пределах допуска. */
export function matchCount(a: BarNote[], b: BarNote[]): number {
  if (!a.length || !b.length) return 0;
  const used = new Uint8Array(b.length);
  let k = 0;
  for (const x of a) {
    let best = -1;
    let bestD = TOLERANCE;
    for (let j = 0; j < b.length; j++) {
      if (used[j] || b[j].midi !== x.midi) continue;
      const d = Math.abs(b[j].pos - x.pos);
      if (d <= bestD) {
        bestD = d;
        best = j;
      }
    }
    if (best >= 0) {
      used[best] = 1;
      k++;
    }
  }
  return k;
}

interface Compare {
  ok: boolean;
  exact: boolean;
  k: number;
  n: number;
  diff: number[];
}

const NO: Compare = { ok: false, exact: false, k: 0, n: 0, diff: [] };

/** Первый полный такт куска: затакт в начале песни не сравнивается, повтор начинается с сильной доли. */
export const bodyStart = (song: Song, from: number, to: number) => (song.pickup && from === 0 && to > 1 ? 1 : from);

export function findRepeats(song: Song, boundaries: number[]): ChunkRepeats[] {
  const total = song.measures.length - 1;
  if (total <= 0) return [];
  const ranges = chunkRanges(boundaries, total);
  const bars = barNotes(song);
  const cache: Record<Hand, Map<number, number>> = { R: new Map(), L: new Map() };
  const pair = (h: Hand, x: number, y: number) => {
    const lo = Math.min(x, y);
    const hi = Math.max(x, y);
    const key = lo * total + hi;
    let v = cache[h].get(key);
    if (v === undefined) {
      v = matchCount(bars[h][lo], bars[h][hi]);
      cache[h].set(key, v);
    }
    return v;
  };
  const aligned = new Set(ranges.map(([a, b]) => bodyStart(song, a, b) * (total + 1) + b));
  const isAligned = (p: RepeatPlace) => aligned.has(p.from * (total + 1) + p.to);

  const compare = (h: Hand, a: number, s: number, len: number): Compare => {
    let k = 0;
    let n1 = 0;
    let n2 = 0;
    const diff: number[] = [];
    for (let j = 0; j < len; j++) {
      const c1 = bars[h][a + j].length;
      const c2 = bars[h][s + j].length;
      const kk = c1 && c2 ? pair(h, a + j, s + j) : 0;
      n1 += c1;
      n2 += c2;
      k += kk;
      if (kk < Math.max(c1, c2)) diff.push(a + j);
    }
    if (n1 + n2 === 0) return { ok: true, exact: true, k: 0, n: 0, diff };
    if (!n1 || !n2) return NO;
    const exact = diff.length === 0;
    const score = (2 * k) / (n1 + n2);
    return { ok: exact || (score >= SIMILAR && diff.length * 2 <= len), exact, k, n: n1 + n2, diff };
  };

  const choose = (list: RepeatPlace[], a: number, b: number): Places => {
    const sorted = [...list].sort(
      (x, y) => Number(y.exact) - Number(x.exact) || Number(isAligned(y)) - Number(isAligned(x)) || y.score - x.score || x.from - y.from,
    );
    const picked: RepeatPlace[] = [];
    for (const p of sorted) if (picked.every((q) => p.to <= q.from || p.from >= q.to)) picked.push(p);
    picked.sort((x, y) => x.from - y.from);
    return { prev: picked.filter((p) => p.to <= a), next: picked.filter((p) => p.from >= b) };
  };

  return ranges.map(([from, b]) => {
    const a = bodyStart(song, from, b);
    const len = b - a;
    const hands = HANDS.filter((h) => bars[h].slice(a, b).some((x) => x.length > 0));
    const found: Record<Hand | 'all', RepeatPlace[]> = { all: [], R: [], L: [] };
    if (hands.length) {
      for (let s = bodyStart(song, 0, total); s + len <= total; s++) {
        if (s < b && s + len > a) continue;
        const per: Record<Hand, Compare> = { R: compare('R', a, s, len), L: compare('L', a, s, len) };
        for (const h of hands) {
          const c = per[h];
          if (!c.ok) continue;
          found[h].push({ from: s, to: s + len, exact: c.exact, diff: { R: h === 'R' ? c.diff : [], L: h === 'L' ? c.diff : [] }, score: c.n ? (2 * c.k) / c.n : 1 });
        }
        if (per.R.ok && per.L.ok) {
          const n = per.R.n + per.L.n;
          found.all.push({
            from: s,
            to: s + len,
            exact: per.R.exact && per.L.exact,
            diff: { R: per.R.diff, L: per.L.diff },
            score: n ? (2 * (per.R.k + per.L.k)) / n : 1,
          });
        }
      }
    }
    return {
      hands,
      all: choose(found.all, a, b),
      R: hands.includes('R') ? choose(found.R, a, b) : null,
      L: hands.includes('L') ? choose(found.L, a, b) : null,
    };
  });
}
