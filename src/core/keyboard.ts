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

/** Видимая часть клавиатуры в белых клавишах от A0. Дробная, пока клавиатура плавно меняет масштаб. */
export interface KeySpan {
  start: number;
  count: number;
}

const BLACK_SHIFT: Record<number, number> = { 1: -0.1, 3: 0.1, 6: -0.12, 8: 0, 10: 0.12 };

export function whiteCount(lo: number, hi: number) {
  let n = 0;
  for (let m = lo; m <= hi; m++) if (!isBlack(m)) n++;
  return n;
}

export const spanOf = (lo: number, hi: number): KeySpan => ({ start: whiteCount(A0, lo - 1), count: Math.max(1, whiteCount(lo, hi)) });

export const layoutKeyboard = (lo: number, hi: number, width: number): KeyboardLayout => layoutSpan(spanOf(lo, hi), lo, hi, width);

/** Клавиши lo..hi, когда на ширину экрана приходится span. Крайние могут уходить за край. */
export function layoutSpan(span: KeySpan, lo: number, hi: number, width: number): KeyboardLayout {
  const whiteW = width / span.count;
  const blackW = whiteW * 0.6;
  const keys: KeyRect[] = [];
  const byMidi = new Map<number, KeyRect>();
  let wi = whiteCount(A0, lo - 1) - span.start;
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

/**
 * Какие клавиши показать, чтобы все ноты поместились. Обычно с запасом и от до или фа, как на картинке клавиатуры.
 * tight: только нужные и по одной белой с краёв, для телефона.
 */
export function fitRange(minMidi: number, maxMidi: number, minWhite = 15, tight = false): [number, number] {
  if (!(minMidi <= maxMidi)) return [48, 84];
  const pad = tight ? 1 : 2;
  let lo = Math.max(A0, minMidi - pad);
  let hi = Math.min(C8, maxMidi + pad);
  while (lo > A0 && (tight ? isBlack(lo) : ![0, 5].includes(lo % 12))) lo--;
  while (hi < C8 && (tight ? isBlack(hi) : ![4, 11].includes(hi % 12))) hi++;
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
