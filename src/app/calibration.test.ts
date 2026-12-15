import { describe, expect, it } from 'vitest';
import { measureOffset } from './calibration';

const period = 625;
const clicks = Array.from({ length: 16 }, (_, i) => 1000 + i * period);

describe('калибровка задержки', () => {
  it('медиана смещения нажатий', () => {
    const noise = [5, -8, 3, 0, 12, -4, 7, -2, 1, 9, -6, 4, 0, -3, 6, 2];
    const r = measureOffset(clicks, clicks.map((c, i) => c + 30 + noise[i]), period)!;
    expect(r.hits).toBe(16);
    expect(r.offset).toBeGreaterThanOrEqual(30);
    expect(r.offset).toBeLessThanOrEqual(33);
    expect(r.spread).toBeLessThan(8);
  });

  it('ранние нажатия дают отрицательную поправку', () => {
    const r = measureOffset(clicks, clicks.map((c) => c - 20), period)!;
    expect(r.offset).toBe(-20);
  });

  it('лишние и случайные нажатия не портят результат', () => {
    const presses = clicks.flatMap((c, i) => (i % 3 === 0 ? [c + 40, c + 45, c + 310] : [c + 40]));
    const r = measureOffset(clicks, presses, period)!;
    expect(r.hits).toBe(16);
    expect(r.offset).toBe(40);
  });

  it('мало нажатий: нет результата', () => {
    expect(measureOffset(clicks, clicks.slice(0, 5).map((c) => c + 10), period)).toBeNull();
  });
});
