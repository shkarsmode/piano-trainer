import { A0, C8, isBlack } from './music';

export interface KeyRect {
  midi: number;
  black: boolean;
  x: number;
  w: number;
}

export interface KeyboardLayout {
  lo: number;
  hi: number;
  whiteW: number;
  blackW: number;
  keys: KeyRect[];
  byMidi: Map<number, KeyRect>;
}

const BLACK_SHIFT: Record<number, number> = { 1: -0.1, 3: 0.1, 6: -0.12, 8: 0, 10: 0.12 };

export function whiteCount(lo: number, hi: number) {
  let n = 0;
  for (let m = lo; m <= hi; m++) if (!isBlack(m)) n++;
  return n;
}

export function layoutKeyboard(lo: number, hi: number, width: number): KeyboardLayout {
  const whiteW = width / Math.max(1, whiteCount(lo, hi));
  const blackW = whiteW * 0.6;
  const keys: KeyRect[] = [];
  const byMidi = new Map<number, KeyRect>();
  let wi = 0;
  for (let m = lo; m <= hi; m++) {
    let k: KeyRect;
    if (isBlack(m)) {
      const cx = wi * whiteW + BLACK_SHIFT[m % 12] * whiteW;
      k = { midi: m, black: true, x: cx - blackW / 2, w: blackW };
    } else {
      k = { midi: m, black: false, x: wi * whiteW, w: whiteW };
      wi++;
    }
    keys.push(k);
    byMidi.set(m, k);
  }
  return { lo, hi, whiteW, blackW, keys, byMidi };
}

export function fitRange(minMidi: number, maxMidi: number, minWhite = 15): [number, number] {
  if (!(minMidi <= maxMidi)) return [48, 84];
  let lo = Math.max(A0, minMidi - 2);
  let hi = Math.min(C8, maxMidi + 2);
  while (lo > A0 && ![0, 5].includes(lo % 12)) lo--;
  while (hi < C8 && ![4, 11].includes(hi % 12)) hi++;
  while (whiteCount(lo, hi) < minWhite && (lo > A0 || hi < C8)) {
    if (lo > A0) {
      lo--;
      while (lo > A0 && isBlack(lo)) lo--;
    }
    if (whiteCount(lo, hi) < minWhite && hi < C8) {
      hi++;
      while (hi < C8 && isBlack(hi)) hi++;
    }
  }
  return [lo, hi];
}

export function keyAt(layout: KeyboardLayout, x: number, yFrac: number): number | null {
  if (yFrac < 0.62) {
    for (const k of layout.keys) if (k.black && x >= k.x && x < k.x + k.w) return k.midi;
  }
  for (const k of layout.keys) if (!k.black && x >= k.x && x < k.x + k.w) return k.midi;
  return null;
}
