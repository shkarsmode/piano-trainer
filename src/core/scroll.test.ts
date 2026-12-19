import { describe, expect, it } from 'vitest';
import { nearestStop, Roll, songStops } from './scroll';
import type { Note, Part, Song } from './types';

function song(times: Array<[number, Part?]>, measures: number[]): Song {
  const notes: Note[] = times.map(([time, part = 'R'], id) => ({ id, midi: 60, time, dur: 0.4, vel: 0.8, part, measure: 0 }));
  return {
    id: 'test',
    title: 'Тест',
    composer: '',
    level: 'easy',
    builtin: true,
    bpm: 120,
    meter: [4, 4],
    notes,
    measures,
    pickup: false,
    beats: [],
    pedal: [],
    duration: measures[measures.length - 1],
    hasFingers: false,
  };
}

/** Секунд песни в пикселе: две секунды на 250 пикселей, примерно как на телефоне. */
const PX = 0.008;

/** Крутим кадры по 16 мс, пока не приедем. */
function run(r: Roll) {
  let ms = 0;
  while (r.step(16, PX)) {
    ms += 16;
    if (ms > 10_000) throw new Error('не останавливается');
  }
  return ms;
}

describe('где можно остановиться', () => {
  it('начала тактов и нот, аккорд считается один раз', () => {
    const s = song([[0], [0.5], [0.52], [0.53, 'L'], [1], [2], [2.5, 'L']], [0, 2, 4]);
    expect(songStops(s)).toEqual([0, 0.5, 1, 2, 2.5]);
  });

  it('живая игра: нота чуть мимо черты такта, остановка на самой черте', () => {
    const s = song([[0.02], [1], [1.97], [3]], [0, 2, 4]);
    expect(songStops(s)).toEqual([0, 1, 2, 3]);
  });

  it('пустые такты после последней ноты и фоновые ноты не нужны', () => {
    const s = song([[0], [1], [5, 'bg']], [0, 2, 4, 6]);
    expect(songStops(s)).toEqual([0, 1]);
  });

  it('ближайшая остановка', () => {
    const stops = [0, 1, 2, 4];
    expect(nearestStop(stops, -5)).toBe(0);
    expect(nearestStop(stops, 1.4)).toBe(1);
    expect(nearestStop(stops, 1.6)).toBe(2);
    expect(nearestStop(stops, 2)).toBe(2);
    expect(nearestStop(stops, 99)).toBe(4);
  });
});

describe('прокрутка', () => {
  const stops = Array.from({ length: 41 }, (_, i) => i * 0.5); // 0..20 через полсекунды

  it('палец ведёт один к одному и не выходит за края песни', () => {
    const r = new Roll(stops, 5);
    r.place(6.3);
    expect(r.at).toBe(6.3);
    r.place(-3);
    expect(r.at).toBe(0);
    r.place(50);
    expect(r.at).toBe(20);
  });

  it('колесо едет плавно, щелчки складываются', () => {
    const r = new Roll(stops, 5);
    r.aim(r.goal + 0.7);
    r.step(16, PX);
    expect(r.at).toBeGreaterThan(5);
    expect(r.at).toBeLessThan(5.4);
    r.aim(r.goal + 0.7);
    run(r);
    expect(r.at).toBeCloseTo(6.4, 9);
  });

  it('встаёт на ноту рядом, а далёкую не трогает', () => {
    const r = new Roll(stops, 5.1);
    r.settle(0.15);
    run(r);
    expect(r.at).toBe(5);
    r.place(5.25);
    r.settle(0.15);
    expect(r.goal).toBe(5.25);
  });

  it('после броска катится с той же скоростью и останавливается ровно на ноте', () => {
    const r = new Roll(stops, 5);
    const v = 0.01; // 10 секунд песни за секунду
    r.fling(v, 0.3);
    expect(stops).toContain(r.goal);
    expect(r.goal).toBeGreaterThan(7.5);
    const from = r.at;
    r.step(1, PX);
    expect(r.at - from).toBeCloseTo(v, 3);
    const ms = run(r);
    expect(stops).toContain(r.at);
    expect(ms).toBeLessThan(1700);
  });

  it('взяли ноты до начала песни, во время отсчёта: без скачка, а отпустили, и они встают на первую', () => {
    const r = new Roll(stops, -1.5);
    expect(r.at).toBe(-1.5);
    r.place(-1.2);
    expect(r.at).toBe(-1.2);
    r.settle(0.15);
    run(r);
    expect(r.at).toBe(0);
  });

  it('бросок у края: доезжает до конца песни и не дальше', () => {
    const r = new Roll(stops, 19.5);
    r.fling(0.02, 0.3);
    run(r);
    expect(r.at).toBe(20);
  });
});
