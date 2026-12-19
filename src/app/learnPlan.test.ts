import { describe, expect, it } from 'vitest';
import type { PassStats } from '../core/scoring';
import type { Note, Part, Song } from '../core/types';
import {
  buildPlan,
  evaluatePass,
  freshProgress,
  hardSpots,
  initialTempo,
  makeUnit,
  skipsNotes,
  type LearnConfig,
  type UnitProgress,
  updateMeasureStats,
} from './learnPlan';

function song(measures: number, parts: (m: number) => Part[]): Song {
  const starts = Array.from({ length: measures + 1 }, (_, i) => i * 2);
  const notes: Note[] = [];
  let id = 1;
  for (let m = 0; m < measures; m++) {
    for (const p of parts(m)) notes.push({ id: id++, midi: p === 'L' ? 48 : 72, time: starts[m], dur: 1, vel: 0.7, part: p, measure: m });
  }
  return { id: 's', title: 's', composer: '', level: 'easy', builtin: true, bpm: 120, meter: [4, 4], notes, measures: starts, pickup: false, beats: [], pedal: [], duration: measures * 2, hasFingers: false };
}

const cfg: LearnConfig = { passes: 3, threshold: 0.9, startTempo: 0.7, tempoStep: 0.1, target: 1 };

const stats = (accuracy: number, mode: 'wait' | 'tempo' = 'tempo'): PassStats => ({
  mode,
  total: 10,
  hit: 10,
  ontime: 10,
  early: 0,
  late: 0,
  missed: 0,
  wrong: 0,
  accuracy,
  tempo: 1,
  measureErrors: {},
  measureNotes: {},
});

describe('план учёбы', () => {
  it('куски, склейки соседей и вся песня в конце', () => {
    const s = song(16, () => ['R']);
    const plan = buildPlan(s, [0, 4, 8, 12]);
    expect(plan.map((u) => `${u.kind}:${u.from}-${u.to}`)).toEqual([
      'chunk:0-4',
      'chunk:4-8',
      'glue:0-8',
      'chunk:8-12',
      'glue:4-12',
      'chunk:12-16',
      'glue:8-16',
      'whole:0-16',
    ]);
  });

  it('два куска: склейка и есть вся песня, один кусок: только он', () => {
    const s = song(8, () => ['R']);
    expect(buildPlan(s, [0, 4]).map((u) => u.kind)).toEqual(['chunk', 'chunk', 'glue']);
    expect(buildPlan(s, [0]).map((u) => u.kind)).toEqual(['chunk']);
  });

  it('лесенка шагов зависит от рук в куске', () => {
    const s = song(8, (m) => (m < 4 ? ['R'] : ['R', 'L']));
    const [a, b, glue] = buildPlan(s, [0, 4]);
    expect(a.steps).toEqual(['listen', 'waitR', 'tempo']);
    expect(a.hands).toBe('R');
    expect(b.steps).toEqual(['listen', 'waitR', 'waitL', 'waitBoth', 'tempo']);
    expect(b.hands).toBe('both');
    expect(glue.steps).toEqual(['tempo']);
    expect(makeUnit(s, 'hard', 5, 6).steps).toEqual(['waitBoth', 'tempo']);
  });
});

describe('оценка прохода', () => {
  const s = song(4, () => ['R', 'L']);
  const unit = buildPlan(s, [0])[0];
  const run = (p: UnitProgress, acc: number | null) => evaluatePass(unit, p, acc === null ? null : stats(acc), cfg);

  it('слушание сразу переводит на следующий шаг', () => {
    const r = run(freshProgress(0.7), null);
    expect(r.event).toBe('next-step');
    expect(r.progress.step).toBe(1);
  });

  it('шаг ожидания: два чистых подряд, промах сбрасывает серию', () => {
    let p = { ...freshProgress(0.7), step: 1 };
    let r = run(p, 0.95);
    expect(r.event).toBe('streak');
    expect(r.progress.streak).toBe(1);
    r = run(r.progress, 0.6);
    expect(r.event).toBe('again');
    expect(r.progress.streak).toBe(0);
    r = run(r.progress, 0.9);
    r = run(r.progress, 1);
    expect(r.event).toBe('next-step');
    p = r.progress;
    expect(p.step).toBe(2);
    expect(p.streak).toBe(0);
  });

  it('в темпе: чистый проход ускоряет до 100%, там нужно 3 чистых подряд', () => {
    let p: UnitProgress = { ...freshProgress(0.7), step: 4 };
    const events: string[] = [];
    for (const acc of [0.95, 0.92, 0.97, 0.91, 0.5, 0.93, 0.94, 0.99]) {
      const r = run(p, acc);
      events.push(`${r.event}@${r.progress.tempo}`);
      p = r.progress;
    }
    expect(events).toEqual([
      'tempo-up@0.8',
      'tempo-up@0.9',
      'tempo-up@1',
      'streak@1',
      'tempo-down@0.95',
      'tempo-up@1',
      'streak@1',
      'streak@1',
    ]);
    const r = run(p, 0.96);
    expect(r.event).toBe('learned');
    expect(r.progress.learned).toBe(true);
    expect(r.progress.bestTempo).toBe(1);
    expect(r.progress.bestAccuracy).toBe(0.99);
  });

  it('темп не опускается ниже минимума', () => {
    const r = run({ ...freshProgress(0.4), step: 4 }, 0.2);
    expect(r.event).toBe('again');
    expect(r.progress.tempo).toBe(0.4);
  });

  it('вся песня выучена после одного чистого прохода в полном темпе', () => {
    const big = song(12, () => ['R']);
    const whole = buildPlan(big, [0, 4, 8]).find((u) => u.kind === 'whole')!;
    const r = evaluatePass(whole, { ...freshProgress(1), step: 0 }, stats(0.93), cfg);
    expect(r.event).toBe('learned');
  });
});

describe('старт с места, куда пролистали', () => {
  // Такты по 2 с. Правая играет в начале каждого, левая только со второго.
  const s = song(4, (m) => (m === 0 ? ['R'] : ['R', 'L']));
  const unit = makeUnit(s, 'chunk', 0, 4);

  it('с самого начала куска это обычный проход', () => {
    expect(skipsNotes(s, unit, 'both', 0)).toBe(false);
    expect(skipsNotes(s, makeUnit(s, 'chunk', 2, 4), 'both', 4)).toBe(false);
  });

  it('нота осталась позади: в счёт такой проход не идёт', () => {
    expect(skipsNotes(s, unit, 'R', 0.5)).toBe(true);
    expect(skipsNotes(s, unit, 'both', 2)).toBe(true);
  });

  it('позади только чужая рука: ничего не пропущено', () => {
    expect(skipsNotes(s, unit, 'L', 2)).toBe(false);
    expect(skipsNotes(s, unit, 'L', 2.1)).toBe(true);
  });
});

describe('стартовый темп склеек', () => {
  it('склейка начинается чуть ниже худшего из лучших темпов кусков', () => {
    const s = song(12, () => ['R']);
    const plan = buildPlan(s, [0, 4, 8]);
    const progress = {
      'chunk:0-4': { ...freshProgress(1), learned: true, bestTempo: 1 },
      'chunk:4-8': { ...freshProgress(1), learned: true, bestTempo: 0.9 },
    };
    const glue = plan.find((u) => u.key === 'glue:0-8')!;
    expect(initialTempo(glue, plan, progress, cfg)).toBe(0.8);
    expect(initialTempo(plan[0], plan, progress, cfg)).toBe(0.7);
    const whole = plan.find((u) => u.kind === 'whole')!;
    expect(initialTempo(whole, plan, {}, cfg)).toBe(0.7);
  });
});

describe('трудные места', () => {
  const pass = (errs: Record<number, number>): PassStats => ({ ...stats(0.8), measureErrors: errs, measureNotes: { 0: 4, 1: 4, 2: 4, 3: 4, 4: 4, 5: 4 } });

  it('ошибки копятся с затуханием, разовая ошибка забывается', () => {
    let ms = updateMeasureStats({}, pass({ 2: 2 }), 0, 6);
    expect(ms[2]).toBe(0.5);
    expect(hardSpots(ms, 6)).toEqual([[2, 3]]);
    for (let i = 0; i < 6; i++) ms = updateMeasureStats(ms, pass({}), 0, 6);
    expect(hardSpots(ms, 6)).toEqual([]);
  });

  it('соседние трудные такты объединяются, самые трудные первыми', () => {
    let ms = {};
    for (let i = 0; i < 3; i++) ms = updateMeasureStats(ms, pass({ 1: 1, 4: 3, 5: 2 }), 0, 6);
    expect(hardSpots(ms, 6)).toEqual([
      [4, 6],
      [1, 2],
    ]);
  });
});
