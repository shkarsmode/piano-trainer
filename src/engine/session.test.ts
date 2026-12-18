import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WINDOWS } from '../core/scoring';
import type { Note, Song } from '../core/types';
import { Session, type PassConfig } from './session';

// 120 BPM, 4/4: доля 0.5 с, такт 2 с, четыре такта, по ноте на каждую долю.
function song(): Song {
  const beats = Array.from({ length: 16 }, (_, i) => ({ time: i * 0.5, downbeat: i % 4 === 0 }));
  const notes: Note[] = beats.map((b, i) => ({ id: i, midi: 60 + (i % 12), time: b.time, dur: 0.4, vel: 0.8, part: 'R', measure: Math.floor(i / 4) }));
  return {
    id: 'test',
    title: 'Тест',
    composer: '',
    level: 'easy',
    builtin: true,
    bpm: 120,
    meter: [4, 4],
    notes,
    measures: [0, 2, 4, 6, 8],
    pickup: false,
    beats,
    pedal: [],
    duration: 8,
    hasFingers: false,
  };
}

const listen: PassConfig = { mode: 'listen', hands: 'both', otherHand: 'computer', from: 0, to: 4, tempo: 1, countIn: true, metronome: false };

function setup() {
  const clicks: number[] = [];
  const out = { noteOn() {}, noteOff() {}, pedal() {}, release() {}, cancel() {} };
  const session = new Session({
    out: () => out,
    clicks: () => ({ click: (wall: number) => clicks.push(wall) }),
    latencyMs: () => 0,
    windows: () => WINDOWS.normal,
  });
  session.load(song());
  return { session, clicks };
}

/** Ждём ms и даём сессии отработать свой таймер. */
const wait = (ms: number) => vi.advanceTimersByTime(ms);

describe('пауза как у видео', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
  });
  afterEach(() => vi.useRealTimers());

  it('после паузы ноты стоят, пока идёт отсчёт в такт, и музыка идёт с того же места', () => {
    const { session, clicks } = setup();
    session.start(listen);
    wait(2000 + 2300); // отсчёт 2 с, потом 2.3 с песни: между долями 2.0 и 2.5
    session.pause();
    const at = session.viewTime();
    expect(at).toBeCloseTo(2.3, 1);
    expect(session.state).toBe('paused');

    wait(5000);
    expect(session.viewTime()).toBeCloseTo(at, 6);

    clicks.length = 0;
    const resumed = performance.now();
    session.resume();
    expect(session.state).toBe('countin');
    expect(session.countdown(performance.now())).toBe(4);

    // Отсчёт: доли 0.5, 1.0, 1.5 и 2.0 песни, ноты всё это время стоят на месте паузы.
    for (const [ms, n] of [[100, 4], [600, 3], [1100, 2], [1600, 1], [1700, 1]] as const) {
      wait(ms - (performance.now() - resumed));
      expect(session.viewTime()).toBeCloseTo(at, 6);
      expect(session.countdown(performance.now())).toBe(n);
    }

    // Последний щелчок на доле 2.0, место паузы 2.3: музыка идёт через 1.8 с после нажатия.
    wait(1850 - (performance.now() - resumed));
    expect(session.state).toBe('playing');
    expect(session.viewTime()).toBeCloseTo(at + 0.05, 6);

    // Щелчки отсчёта ровно через долю, первый сразу при нажатии.
    const gaps = clicks.slice(0, 4).map((w) => Math.round(w - resumed));
    expect(gaps).toEqual([0, 500, 1000, 1500]);
  });

  it('пауза во время отсчёта остаётся там, откуда пойдёт музыка', () => {
    const { session } = setup();
    session.start({ ...listen, from: 1 });
    wait(700);
    expect(session.state).toBe('countin');
    session.pause();
    expect(session.viewTime()).toBeCloseTo(2, 6);
    expect(session.position()).toBeCloseTo(2, 6);
    session.resume();
    wait(300);
    expect(session.viewTime()).toBeCloseTo(2, 6);
    expect(session.position()).toBeCloseTo(2, 6);
  });

  it('в режиме ожидания продолжает сразу, без отсчёта', () => {
    const { session } = setup();
    session.start({ ...listen, mode: 'wait', countIn: false });
    wait(300);
    session.pause();
    const at = session.viewTime();
    session.resume();
    expect(session.state).toBe('playing');
    expect(session.viewTime()).toBeCloseTo(at, 6);
  });
});
