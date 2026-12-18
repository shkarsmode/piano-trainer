import { describe, expect, it } from 'vitest';
import { darken, parseColor } from './color';

describe('цвета нот', () => {
  it('разбирает цвета из темы', () => {
    expect(parseColor('#5b9dff')).toEqual([91, 157, 255, 1]);
    expect(parseColor(' #fff ')).toEqual([255, 255, 255, 1]);
    expect(parseColor('rgba(8, 10, 14, 0.8)')).toEqual([8, 10, 14, 0.8]);
    expect(parseColor('rgb(1 2 3 / 50%)')).toEqual([1, 2, 3, 0.5]);
    expect(parseColor('blue')).toBeNull();
  });

  it('темнее, но тот же оттенок', () => {
    expect(darken('#5b9dff', 0.5)).toBe('rgb(46, 79, 128)');
    expect(darken('#f0a640', 1)).toBe('rgb(240, 166, 64)');
    expect(darken('rgba(100, 200, 50, 0.5)', 0.5)).toBe('rgba(50, 100, 25, 0.5)');
  });

  it('непонятный цвет остаётся как есть', () => {
    expect(darken('blue', 0.5)).toBe('blue');
  });
});
