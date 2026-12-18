import { describe, expect, it } from 'vitest';
import { fitRange, keyAt, layoutKeyboard, layoutSpan, spanOf, whiteCount } from './keyboard';

describe('клавиатура на экране', () => {
  it('белые клавиши делят всю ширину поровну, чёрные стоят между ними', () => {
    const l = layoutKeyboard(60, 71, 700);
    expect(l.whiteW).toBe(100);
    expect(l.byMidi.get(60)).toMatchObject({ x: 0, w: 100, black: false });
    expect(l.byMidi.get(71)).toMatchObject({ x: 600, w: 100 });
    const cis = l.byMidi.get(61)!;
    expect(cis.black).toBe(true);
    expect(cis.x + cis.w / 2).toBeGreaterThan(80);
    expect(cis.x + cis.w / 2).toBeLessThan(120);
  });

  it('пока масштаб меняется, клавиши стоят на промежуточных местах', () => {
    const from = spanOf(48, 71);
    const to = spanOf(60, 71);
    const half = { start: (from.start + to.start) / 2, count: (from.count + to.count) / 2 };
    const l = layoutSpan(half, 48, 71, 1050);
    expect(l.whiteW).toBe(100);
    expect(l.byMidi.get(48)!.x).toBeCloseTo(-350);
    expect(l.byMidi.get(60)!.x).toBeCloseTo(350);
  });

  it('клавиша за левым краем не сдвигает остальные', () => {
    const l = layoutSpan(spanOf(67, 76), 66, 77, 600);
    expect(l.byMidi.get(67)!.x).toBeCloseTo(0);
    expect(l.byMidi.get(66)!.x).toBeLessThan(0);
    expect(l.byMidi.get(66)!.x + l.byMidi.get(66)!.w).toBeGreaterThan(0);
  });

  it('для телефона берём только нужные клавиши и по одной с краёв', () => {
    expect(fitRange(45, 76, 15, true)).toEqual([43, 77]);
    const [lo, hi] = fitRange(45, 76);
    expect(whiteCount(lo, hi)).toBeGreaterThan(whiteCount(43, 77));
  });

  it('для пары нот всё равно видно не меньше заданного числа клавиш', () => {
    const [lo, hi] = fitRange(64, 67, 10, true);
    expect(whiteCount(lo, hi)).toBe(10);
    expect(lo).toBeLessThanOrEqual(64);
    expect(hi).toBeGreaterThanOrEqual(67);
  });

  it('касание верхней части попадает в чёрную клавишу, нижней в белую', () => {
    const l = layoutKeyboard(60, 71, 700);
    const x = l.byMidi.get(61)!.x + 5;
    expect(keyAt(l, x, 0.3)).toBe(61);
    expect(keyAt(l, x, 0.9)).toBe(60);
  });
});
