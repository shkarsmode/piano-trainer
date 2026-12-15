import { describe, expect, it } from 'vitest';
import { groupChords, TempoScorer, WaitScorer, WINDOWS } from './scoring';
import type { Note, Part } from './types';

let nextId = 1;
const mk = (midi: number, time: number, dur = 0.25, part: Part = 'R', measure = 0): Note => ({ id: nextId++, midi, time, dur, vel: 0.7, part, measure });
const measureOf = (t: number) => Math.max(0, Math.floor(t / 2));

describe('TempoScorer', () => {
  it('в пределах ±80 мс вовремя, дальше рано или поздно', () => {
    const notes = [mk(60, 1), mk(62, 2), mk(64, 3), mk(65, 4)];
    const s = new TempoScorer(notes, [], WINDOWS.normal, 1, measureOf);
    expect(s.press(60, 1.07).verdict).toBe('ontime');
    expect(s.press(62, 1.88).verdict).toBe('early');
    const late = s.press(64, 3.2);
    expect(late.verdict).toBe('late');
    expect(Math.round(late.deltaMs!)).toBe(200);
    expect(s.press(65, 4 - 0.08).verdict).toBe('ontime');
  });

  it('нажатие дальше окна промаха считается ошибкой, а нота пропущенной', () => {
    const notes = [mk(60, 1)];
    const s = new TempoScorer(notes, [], WINDOWS.normal, 1, measureOf);
    expect(s.press(60, 1.3).verdict).toBe('wrong');
    expect(s.advance(1.3).map((n) => n.id)).toEqual([notes[0].id]);
    const st = s.finish();
    expect(st.missed).toBe(1);
    expect(st.wrong).toBe(1);
    expect(st.accuracy).toBe(0);
  });

  it('окна считаются в реальном времени с учётом темпа', () => {
    const notes = [mk(60, 1), mk(62, 2)];
    const s = new TempoScorer(notes, [], WINDOWS.normal, 0.5, measureOf);
    expect(s.press(60, 1.03).verdict).toBe('ontime');
    expect(s.press(62, 2.05).verdict).toBe('late');
  });

  it('аккорд: каждая нота оценивается отдельно, не нажатая пропущена', () => {
    const notes = [mk(60, 1), mk(64, 1), mk(67, 1)];
    const s = new TempoScorer(notes, [], WINDOWS.normal, 1, measureOf);
    expect(s.press(67, 0.99).verdict).toBe('ontime');
    expect(s.press(60, 1.02).verdict).toBe('ontime');
    s.advance(2);
    const st = s.finish();
    expect(st.ontime).toBe(2);
    expect(st.missed).toBe(1);
  });

  it('быстрые повторы одной ноты: каждое нажатие идёт своей ноте', () => {
    const notes = [mk(64, 1, 0.1), mk(64, 1.12, 0.1)];
    const s = new TempoScorer(notes, [], WINDOWS.normal, 1, measureOf);
    const a = s.press(64, 1.07);
    const b = s.press(64, 1.19);
    expect(a.note!.id).toBe(notes[0].id);
    expect(b.note!.id).toBe(notes[1].id);
    expect([a.verdict, b.verdict]).toEqual(['ontime', 'ontime']);
  });

  it('пропущенная первая из повторов не крадёт вторую', () => {
    const notes = [mk(64, 1, 0.1), mk(64, 1.12, 0.1)];
    const s = new TempoScorer(notes, [], WINDOWS.normal, 1, measureOf);
    const r = s.press(64, 1.12);
    expect(r.note!.id).toBe(notes[1].id);
    expect(r.verdict).toBe('ontime');
    s.advance(3);
    expect(s.finish().missed).toBe(1);
  });

  it('долгая нота: одно нажатие засчитано, лишнее нажатие посреди ноты ошибка', () => {
    const notes = [mk(60, 1, 2)];
    const s = new TempoScorer(notes, [], WINDOWS.normal, 1, measureOf);
    expect(s.press(60, 1.01).verdict).toBe('ontime');
    s.advance(2.5);
    expect(s.press(60, 2).verdict).toBe('wrong');
    const st = s.finish();
    expect(st.ontime).toBe(1);
    expect(st.missed).toBe(0);
    expect(st.wrong).toBe(1);
  });

  it('нота чужой партии не считается ошибкой', () => {
    const mine = [mk(72, 1)];
    const other = [mk(48, 1, 1, 'L')];
    const s = new TempoScorer(mine, other, WINDOWS.normal, 1, measureOf);
    expect(s.press(48, 1.5).verdict).toBe('neutral');
    expect(s.press(50, 1.5).verdict).toBe('wrong');
  });

  it('точность: вовремя 1, рано или поздно 0.75, ошибки в знаменателе', () => {
    const notes = [mk(60, 1), mk(62, 2, 0.25, 'R', 1), mk(64, 3, 0.25, 'R', 1), mk(65, 4, 0.25, 'R', 2)];
    const s = new TempoScorer(notes, [], WINDOWS.normal, 1, measureOf);
    s.press(60, 1);
    s.press(62, 2.15);
    s.press(64, 3);
    s.press(65, 4);
    s.press(70, 4);
    const st = s.finish();
    expect(st.accuracy).toBeCloseTo((3 + 0.75) / 5);
    expect(st.measureErrors[1]).toBe(0.5);
    expect(st.measureErrors[2]).toBe(1);
  });
});

describe('WaitScorer', () => {
  it('аккорд принимается в любом порядке и не обязательно одновременно', () => {
    const notes = [mk(60, 1), mk(64, 1), mk(67, 1), mk(62, 2)];
    const s = new WaitScorer(notes, [], 1);
    expect(s.gateTime()).toBe(1);
    expect(s.press(67, 1, 0).advanced).toBe(false);
    expect(s.press(60, 1, 500).advanced).toBe(false);
    const r = s.press(64, 1, 2000);
    expect(r.verdict).toBe('ok');
    expect(r.advanced).toBe(true);
    expect(s.gateTime()).toBe(2);
  });

  it('неверная клавиша не двигает ноты и считается ошибкой', () => {
    const notes = [mk(60, 1), mk(62, 2)];
    const s = new WaitScorer(notes, [], 1);
    expect(s.press(61, 1, 0).verdict).toBe('wrong');
    expect(s.gateTime()).toBe(1);
    s.press(60, 1, 1000);
    s.press(62, 2, 2000);
    const st = s.finish();
    expect(st.hit).toBe(2);
    expect(st.wrong).toBe(1);
    expect(st.accuracy).toBeCloseTo(2 / 3);
  });

  it('повтор той же ноты требует нового нажатия', () => {
    const notes = [mk(64, 1), mk(64, 1.5)];
    const s = new WaitScorer(notes, [], 1);
    expect(s.press(64, 1, 0).advanced).toBe(true);
    expect(s.done).toBe(false);
    expect(s.press(64, 1.5, 300).advanced).toBe(true);
    expect(s.done).toBe(true);
  });

  it('повторное нажатие уже взятой ноты аккорда не ошибка', () => {
    const notes = [mk(60, 1), mk(64, 1)];
    const s = new WaitScorer(notes, [], 1);
    s.press(60, 1, 0);
    expect(s.press(60, 1, 100).verdict).toBe('neutral');
    expect(s.finish().wrong).toBe(0);
  });

  it('нота следующего аккорда, взятая чуть раньше, переносится и не считается ошибкой', () => {
    const notes = [mk(60, 1), mk(64, 1), mk(65, 2)];
    const s = new WaitScorer(notes, [], 1);
    s.press(60, 1, 0);
    expect(s.press(65, 1, 100).verdict).toBe('wrong');
    expect(s.press(64, 1, 160).advanced).toBe(true);
    expect(s.done).toBe(true);
    expect(s.finish().wrong).toBe(0);
  });

  it('слишком раннее нажатие следующей ноты не переносится', () => {
    const notes = [mk(60, 1), mk(64, 1), mk(65, 2)];
    const s = new WaitScorer(notes, [], 1);
    s.press(60, 1, 0);
    s.press(65, 1, 100);
    s.press(64, 1, 600);
    expect(s.done).toBe(false);
    expect(s.pendingMidis.has(65)).toBe(true);
  });

  it('ноты чужой партии рядом по времени нейтральны', () => {
    const s = new WaitScorer([mk(72, 1)], [mk(48, 1.2, 1, 'L')], 1);
    expect(s.press(48, 1, 0).verdict).toBe('neutral');
  });

  it('группирует аккорды с небольшим разбросом', () => {
    const g = groupChords([mk(60, 1), mk(64, 1.02), mk(67, 1.2)]);
    expect(g.map((x) => x.notes.length)).toEqual([2, 1]);
  });
});
